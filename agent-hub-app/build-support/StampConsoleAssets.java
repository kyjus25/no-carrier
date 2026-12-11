import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Build-only step for cache-busting the console assets (#71); run from
 * {@code agent-hub-app/pom.xml} as a single-file Java program at
 * {@code process-classes} and never packaged in the jar.
 *
 * <p>Learns the emitted JS bundle name ({@code console-[A-Z2-7]{8}.js}, from
 * esbuild's {@code [hash]} entry name) from the esbuild metafile, hashes the
 * compiled CSS bytes with SHA-256 (first 16 lowercase hex chars) and renames
 * the intermediate {@code console.css} to {@code console-<hash>.css},
 * deletes stale or unhashed console assets left by incremental builds, and
 * stamps both hashed names into the copied {@code console.html} in place of
 * the {@code __CONSOLE_JS_ASSET__}/{@code __CONSOLE_CSS_ASSET__} placeholders.
 * On an incremental rebuild the resources step may leave the previously
 * stamped HTML in {@code target/classes} untouched, so an already-stamped
 * hashed name is replaced in place rather than treated as an error.
 *
 * <p>Every name is a pure function of file content: no timestamps, absolute
 * paths or randomness, and bytes are copied unchanged, so identical content
 * yields identical names and files on any build host.
 */
final class StampConsoleAssets {

    private static final Pattern JS_NAME = Pattern.compile("console-[A-Z2-7]{8}\\.js");
    private static final Pattern CSS_NAME = Pattern.compile("console-[0-9a-f]{16}\\.css");
    private static final String JS_TOKEN = "__CONSOLE_JS_ASSET__";
    private static final String CSS_TOKEN = "__CONSOLE_CSS_ASSET__";

    private StampConsoleAssets() {
    }

    /**
     * @param args esbuild metafile path, then the web output directory
     * @throws IOException on any file problem; the build fails rather than shipping unstamped HTML
     */
    public static void main(final String[] args) throws IOException {
        if (args.length != 2) {
            throw new IllegalArgumentException(
                    "usage: StampConsoleAssets <esbuild-metafile.json> <web-output-directory>");
        }
        final var metafile = Path.of(args[0]);
        final var webDir = Path.of(args[1]);
        final var jsName = jsNameFromMetafile(metafile, webDir);
        final var cssName = hashedCssName(webDir);
        deleteStaleConsoleAssets(webDir, jsName, cssName);
        stampHtml(webDir, jsName, cssName);
        System.out.println("stamped console assets: " + jsName + " " + cssName);
    }

    private static String jsNameFromMetafile(final Path metafile, final Path webDir) throws IOException {
        final var json = Files.readString(metafile, StandardCharsets.UTF_8);
        final var outputs = json.indexOf("\"outputs\"");
        final var openBrace = outputs < 0 ? -1 : json.indexOf('{', outputs);
        final var name = openBrace < 0 ? null : firstJsonString(json, openBrace + 1);
        final var base = name == null ? null : name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
        if (base == null || !JS_NAME.matcher(base).matches()) {
            throw new IllegalStateException("esbuild metafile names no console-[hash].js bundle: " + name);
        }
        if (!Files.isRegularFile(webDir.resolve(base))) {
            throw new IllegalStateException("metafile bundle is missing from the web output directory: " + base);
        }
        return base;
    }

    /**
     * Reads the first JSON string token at or after {@code from}, honouring backslash escapes.
     * Only the metafile's first output key is needed: the console entry emits exactly one bundle.
     */
    private static String firstJsonString(final String json, final int from) {
        var i = from;
        while (i < json.length() && json.charAt(i) != '"') {
            i++;
        }
        if (i >= json.length()) {
            return null;
        }
        final var text = new StringBuilder();
        i++;
        while (i < json.length()) {
            final var ch = json.charAt(i);
            if (ch == '\\' && i + 1 < json.length()) {
                text.append(json.charAt(i + 1));
                i += 2;
            } else if (ch == '"') {
                return text.toString();
            } else {
                text.append(ch);
                i++;
            }
        }
        return null;
    }

    private static String hashedCssName(final Path webDir) throws IOException {
        final var intermediate = webDir.resolve("console.css");
        if (Files.isRegularFile(intermediate)) {
            final var bytes = Files.readAllBytes(intermediate);
            final String hex;
            try {
                hex = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            } catch (final NoSuchAlgorithmException e) {
                throw new IllegalStateException("SHA-256 is required to hash the console CSS", e);
            }
            final var name = "console-" + hex.substring(0, 16) + ".css";
            Files.write(webDir.resolve(name), bytes);
            Files.delete(intermediate);
            return name;
        }
        // Idempotent rerun in the same build tree: the intermediate was already renamed.
        final var existing = new ArrayList<String>();
        try (final var stream = Files.list(webDir)) {
            stream.map(path -> path.getFileName().toString())
                    .filter(name -> CSS_NAME.matcher(name).matches())
                    .forEach(existing::add);
        }
        if (existing.size() != 1) {
            throw new IllegalStateException(
                    "expected the compiled console.css intermediate or exactly one hashed CSS file in " + webDir);
        }
        return existing.get(0);
    }

    private static void deleteStaleConsoleAssets(final Path webDir, final String jsName, final String cssName)
            throws IOException {
        final List<Path> stale = new ArrayList<>();
        try (final DirectoryStream<Path> stream = Files.newDirectoryStream(webDir)) {
            for (final var entry : stream) {
                final var name = entry.getFileName().toString();
                final var consoleAsset = JS_NAME.matcher(name).matches() || CSS_NAME.matcher(name).matches()
                        || name.equals("console.js") || name.equals("console.css");
                if (consoleAsset && !name.equals(jsName) && !name.equals(cssName)) {
                    stale.add(entry);
                }
            }
        }
        for (final var entry : stale) {
            Files.deleteIfExists(entry);
        }
    }

    private static void stampHtml(final Path webDir, final String jsName, final String cssName) throws IOException {
        final var htmlPath = webDir.resolve("console.html");
        final var html = Files.readString(htmlPath, StandardCharsets.UTF_8);
        var stamped = stampAsset(html, JS_TOKEN, JS_NAME, jsName);
        stamped = stampAsset(stamped, CSS_TOKEN, CSS_NAME, cssName);
        if (!stamped.contains("/assets/" + jsName) || !stamped.contains("/assets/" + cssName)) {
            throw new IllegalStateException(
                    "console.html does not reference the hashed asset names " + jsName + " / " + cssName);
        }
        if (stamped.contains("__CONSOLE_")) {
            throw new IllegalStateException("console.html still contains an unstamped asset placeholder");
        }
        Files.writeString(htmlPath, stamped, StandardCharsets.UTF_8);
    }

    /**
     * Stamps one asset reference: the placeholder on a fresh copy, or the previously
     * stamped hashed name on an incremental rebuild whose resources step left the
     * already-stamped HTML in place (its timestamp is newer than the source, so it is
     * not recopied even when the JS/CSS content — and therefore its hash — changed).
     */
    private static String stampAsset(final String html, final String token, final Pattern hashedName,
            final String name) {
        if (html.contains(token)) {
            return html.replace(token, name);
        }
        final var matcher = hashedName.matcher(html);
        if (matcher.find()) {
            return matcher.replaceAll(Matcher.quoteReplacement(name));
        }
        throw new IllegalStateException(
                "console.html references neither the " + token + " placeholder nor a hashed asset for " + name);
    }
}
