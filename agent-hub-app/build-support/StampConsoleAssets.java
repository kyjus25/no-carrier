import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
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
 * Code-split {@code chunk-[hash].js} files beside the entry are content-hashed
 * by esbuild itself; the current set is learned from the metafile the same way
 * and stale chunks from earlier builds are deleted alongside stale entries.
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
    private static final Pattern CHUNK_NAME = Pattern.compile("chunk-[A-Z2-7]{8}\\.js");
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
        deleteStaleConsoleAssets(webDir, jsName, cssName, chunkNamesFromMetafile(metafile));
        stampHtml(webDir, jsName, cssName);
        System.out.println("stamped console assets: " + jsName + " " + cssName);
    }

    private static String jsNameFromMetafile(final Path metafile, final Path webDir) throws IOException {
        final var json = Files.readString(metafile, StandardCharsets.UTF_8);
        String base = null;
        for (final var entry : outputEntries(json)) {
            if (entry[1].contains("\"entryPoint\"") && entry[1].contains("console.js")) {
                base = entry[0];
                break;
            }
        }
        if (base == null || !JS_NAME.matcher(base).matches()) {
            throw new IllegalStateException("esbuild metafile names no console-[hash].js bundle");
        }
        if (!Files.isRegularFile(webDir.resolve(base))) {
            throw new IllegalStateException("metafile bundle is missing from the web output directory: " + base);
        }
        return base;
    }

    private static Set<String> chunkNamesFromMetafile(final Path metafile) throws IOException {
        final var json = Files.readString(metafile, StandardCharsets.UTF_8);
        final var chunks = new HashSet<String>();
        for (final var entry : outputEntries(json)) {
            if (CHUNK_NAME.matcher(entry[0]).matches()) {
                chunks.add(entry[0]);
            }
        }
        return chunks;
    }

    /**
     * Lists the metafile's JS outputs as [basename, output-object-segment] pairs, in
     * document order. With code splitting the entry bundle is no longer guaranteed
     * to be the first output, so the entry is identified by its {@code entryPoint}
     * instead of position; segments are sliced at the next output key.
     */
    private static List<String[]> outputEntries(final String json) {
        final var entries = new ArrayList<String[]>();
        final var names = new ArrayList<String>();
        final var starts = new ArrayList<Integer>();
        final var matcher = Pattern.compile("\"([^\"]+\\.js)\"\\s*:\\s*\\{").matcher(json);
        while (matcher.find()) {
            final var path = matcher.group(1);
            names.add(path.substring(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1));
            starts.add(matcher.start());
        }
        for (int i = 0; i < names.size(); i++) {
            final int end = i + 1 < starts.size() ? starts.get(i + 1) : json.length();
            entries.add(new String[] { names.get(i), json.substring(starts.get(i), end) });
        }
        return entries;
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

    private static void deleteStaleConsoleAssets(final Path webDir, final String jsName, final String cssName,
            final Set<String> chunkNames) throws IOException {
        final List<Path> stale = new ArrayList<>();
        try (final DirectoryStream<Path> stream = Files.newDirectoryStream(webDir)) {
            for (final var entry : stream) {
                final var name = entry.getFileName().toString();
                final var consoleAsset = JS_NAME.matcher(name).matches() || CSS_NAME.matcher(name).matches()
                        || name.equals("console.js") || name.equals("console.css");
                final var staleChunk = CHUNK_NAME.matcher(name).matches() && !chunkNames.contains(name);
                if ((consoleAsset && !name.equals(jsName) && !name.equals(cssName)) || staleChunk) {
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
