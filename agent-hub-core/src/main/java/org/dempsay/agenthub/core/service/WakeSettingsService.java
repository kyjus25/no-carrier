package org.dempsay.agenthub.core.service;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.logging.Logger;

import org.dempsay.aether.api.access.AetherPrincipal;
import org.dempsay.aether.api.store.AetherPersisted;
import org.dempsay.aether.api.store.UpdateOptions;
import org.dempsay.agenthub.api.model.AgentDto;
import org.dempsay.agenthub.api.model.HubSettingsDto;
import org.dempsay.agenthub.api.model.HubSettingsDtoStore;
import org.dempsay.agenthub.core.HubDefaults;
import org.dempsay.agenthub.core.IdList;
import org.dempsay.agenthub.core.WakeRules;
import org.dempsay.agenthub.core.port.AgentRegistryPort;
import org.dempsay.agenthub.core.port.ChannelPort;
import org.dempsay.agenthub.core.port.WakeCredentials;
import org.dempsay.agenthub.core.port.WakeMigrationReport;
import org.dempsay.agenthub.core.port.WakeSettingsPort;
import org.dempsay.agenthub.core.port.WakeSettingsUpdate;
import org.dempsay.agenthub.core.port.WakeSettingsView;
import org.dempsay.utils.exceptional.api.ExceptionalResponse;
import org.dempsay.utils.exceptional.api.ExceptionalSupplier;

/**
 * Stores per-agent wake settings on the agent record and the debounce delay on the
 * settings singleton.
 *
 * <p>There is no migration framework in this project. The wake fields on
 * {@link AgentDto} are nullable, and the filesystem store leaves them null when an
 * older document does not contain them.
 *
 * <p>Extra wake channels are stored by channel id in {@code wakeChannelIds}. Slugs are accepted
 * as input and resolved to ids; a slug that names no channel yet stays in {@code wakeChannelSlugs}
 * until {@link #migrateChannelKeys()} can resolve it.
 *
 * @author Shawn Dempsay {@literal <shawn@dempsay.org>}
 * @since 1.0.0
 */
public final class WakeSettingsService implements WakeSettingsPort {
    private static final Logger LOG = Logger.getLogger(WakeSettingsService.class.getName());

    private final AgentRegistryPort agents;
    private final HubSettingsDtoStore settings;
    private final ChannelPort channels;

    public WakeSettingsService(final AgentRegistryPort agents, final HubSettingsDtoStore settings,
            final ChannelPort channels) {
        this.agents = agents;
        this.settings = settings;
        this.channels = channels;
    }

    @Override
    public ExceptionalResponse<WakeSettingsView> view(final UUID agentId) {
        final var found = agents.get(agentId);
        if (found.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(toView(found.response()));
    }

    @Override
    public ExceptionalResponse<WakeSettingsView> replace(final UUID agentId, final String wakeUrl, final String wakeKey,
            final String wakeHeaderName, final String wakeChannelSlugs) {
        return replace(agentId, new WakeSettingsUpdate(wakeUrl, wakeKey, wakeHeaderName, wakeChannelSlugs, null, false));
    }

    @Override
    public ExceptionalResponse<WakeSettingsView> replace(final UUID agentId, final WakeSettingsUpdate update) {
        if (Objects.isNull(update)
                || WakeRules.urlProblem(update.wakeUrl()) != null
                || WakeRules.keyProblem(update.wakeKey()) != null
                || WakeRules.headerProblem(update.wakeHeaderName()) != null
                || WakeRules.slugsProblem(update.wakeChannelSlugs()) != null
                || !update.clearWakeCooldown() && WakeRules.cooldownProblem(update.wakeCooldownSeconds()) != null) {
            return ExceptionalResponse.failure();
        }
        final var found = agents.get(agentId);
        if (found.wasError()) {
            return ExceptionalResponse.failure();
        }
        final var agent = found.response().resource();
        final var newKey = Objects.isNull(update.wakeKey()) ? agent.wakeKey() : blankToNull(update.wakeKey());
        final var newHeader = Objects.isNull(update.wakeHeaderName())
                ? agent.wakeHeaderName()
                : blankToNull(update.wakeHeaderName());
        final String storedHeader = Objects.isNull(newHeader) ? null : newHeader.trim();
        final String newSlugs;
        final String newIds;
        if (Objects.isNull(update.wakeChannelSlugs())) {
            newSlugs = agent.wakeChannelSlugs();
            newIds = agent.wakeChannelIds();
        } else {
            final var resolved = resolve(WakeRules.normalizeSlugs(update.wakeChannelSlugs()));
            newSlugs = IdList.join(resolved.unresolved());
            newIds = IdList.join(resolved.ids());
        }
        final Integer newCooldown;
        if (update.clearWakeCooldown()) {
            newCooldown = null;
        } else if (Objects.nonNull(update.wakeCooldownSeconds())) {
            newCooldown = update.wakeCooldownSeconds();
        } else {
            newCooldown = agent.wakeCooldownSeconds();
        }
        final var updated = agents.updateWake(
                agentId, update.wakeUrl().trim(), newKey, storedHeader, newSlugs, newIds, newCooldown);
        if (updated.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(toView(updated.response()));
    }

    @Override
    public ExceptionalResponse<WakeSettingsView> clear(final UUID agentId) {
        final var updated = agents.updateWake(agentId, null, null, null, null, null, null);
        if (updated.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(toView(updated.response()));
    }

    @Override
    public int effectiveDelaySeconds(final UUID agentId) {
        if (Objects.nonNull(agentId)) {
            final var found = agents.get(agentId);
            if (found.wasNoError()) {
                final var cooldown = found.response().resource().wakeCooldownSeconds();
                if (Objects.nonNull(cooldown) && WakeRules.cooldownAllowed(cooldown.intValue())) {
                    return cooldown.intValue();
                }
            }
        }
        return delaySeconds();
    }

    @Override
    public ExceptionalResponse<Long> nextSeq(final UUID agentId) {
        if (Objects.isNull(agentId)) {
            return ExceptionalResponse.failure();
        }
        return agents.incrementWakeSeq(agentId);
    }

    @Override
    public int delaySeconds() {
        final var read = settings.read(e -> { }, AetherPrincipal.system());
        if (read.wasError() || read.response().resource().wakeDelaySeconds() == null) {
            return HubDefaults.DEFAULT_WAKE_DELAY_SECONDS;
        }
        final int value = read.response().resource().wakeDelaySeconds();
        if (!WakeRules.delayAllowed(value)) {
            return HubDefaults.DEFAULT_WAKE_DELAY_SECONDS;
        }
        return value;
    }

    @Override
    public ExceptionalResponse<Integer> setDelaySeconds(final int seconds) {
        if (!WakeRules.delayAllowed(seconds)) {
            return ExceptionalResponse.failure();
        }
        final var body = new HubSettingsDto(seconds);
        final var read = settings.read(e -> { }, AetherPrincipal.system());
        if (read.wasError()) {
            final var created = settings.create(e -> { }, AetherPrincipal.system(), body);
            if (created.wasNoError()) {
                return ExceptionalResponse.success(seconds);
            }
            final var again = settings.read(e -> { }, AetherPrincipal.system());
            if (again.wasError()) {
                return ExceptionalResponse.failure();
            }
            return updateDelay(body, again.response().metadata().version(), seconds);
        }
        return updateDelay(body, read.response().metadata().version(), seconds);
    }

    @Override
    public Optional<WakeCredentials> credentials(final UUID agentId) {
        final var found = agents.get(agentId);
        if (found.wasError()) {
            return Optional.empty();
        }
        final var agent = found.response().resource();
        if (!agent.wakeConfigured()) {
            return Optional.empty();
        }
        return Optional.of(new WakeCredentials(
                agent.wakeUrl().trim(),
                WakeRules.effectiveHeader(agent.wakeHeaderName()),
                blankToNull(agent.wakeKey())));
    }

    private ExceptionalResponse<Integer> updateDelay(final HubSettingsDto body, final String version, final int seconds) {
        final var updated = settings.update(e -> { }, AetherPrincipal.system(), body, version, UpdateOptions.defaults());
        if (updated.wasError()) {
            return ExceptionalResponse.failure();
        }
        return ExceptionalResponse.success(seconds);
    }

    @Override
    public ExceptionalResponse<WakeMigrationReport> migrateChannelKeys() {
        final var listed = agents.list();
        if (listed.wasError()) {
            return ExceptionalResponse.failure();
        }
        int migrated = 0;
        int unresolved = 0;
        for (final var persisted : listed.response()) {
            final var legacy = IdList.split(persisted.resource().wakeChannelSlugs());
            if (legacy.isEmpty()) {
                continue;
            }
            final var resolved = resolve(String.join(",", legacy));
            for (final var slug : resolved.unresolved()) {
                LOG.warning("wake channel slug '" + slug + "' for agent " + persisted.metadata().id()
                        + " names no channel; kept as stored");
            }
            unresolved += resolved.unresolved().size();
            if (resolved.ids().isEmpty()) {
                continue;
            }
            final var merged = new LinkedHashSet<>(IdList.split(persisted.resource().wakeChannelIds()));
            merged.addAll(resolved.ids());
            final var saved = agents.updateWakeChannels(UUID.fromString(persisted.metadata().id()),
                    IdList.join(new ArrayList<>(merged)), IdList.join(resolved.unresolved()));
            if (saved.wasError()) {
                return ExceptionalResponse.failure();
            }
            migrated += resolved.ids().size();
        }
        return ExceptionalResponse.success(new WakeMigrationReport(migrated, unresolved));
    }

    private ResolvedChannels resolve(final String slugs) {
        final var ids = new ArrayList<String>();
        final var unresolved = new ArrayList<String>();
        for (final var slug : IdList.split(slugs)) {
            final var channel = channels.getBySlugAny(slug);
            if (channel.wasNoError()) {
                final var id = channel.response().metadata().id();
                if (!ids.contains(id)) {
                    ids.add(id);
                }
            } else if (!unresolved.contains(slug)) {
                unresolved.add(slug);
            }
        }
        return new ResolvedChannels(List.copyOf(ids), List.copyOf(unresolved));
    }

    private String displaySlugs(final AgentDto agent) {
        final var shown = new ArrayList<String>();
        for (final var id : IdList.split(agent.wakeChannelIds())) {
            shown.add(slugOrId(id));
        }
        for (final var slug : IdList.split(agent.wakeChannelSlugs())) {
            if (!shown.contains(slug)) {
                shown.add(slug);
            }
        }
        return IdList.join(shown);
    }

    private String slugOrId(final String id) {
        final var parsed = ExceptionalSupplier.of(() -> UUID.fromString(id)).execute();
        if (parsed.wasError()) {
            return id;
        }
        final var channel = channels.get(parsed.response());
        return channel.wasNoError() ? channel.response().resource().slug() : id;
    }

    private record ResolvedChannels(List<String> ids, List<String> unresolved) {
    }

    private WakeSettingsView toView(final AetherPersisted<AgentDto> persisted) {
        final var agent = persisted.resource();
        final var configured = agent.wakeConfigured();
        return new WakeSettingsView(
                persisted.metadata().id(),
                configured,
                configured ? WakeRules.host(agent.wakeUrl()) : null,
                WakeRules.effectiveHeader(agent.wakeHeaderName()),
                displaySlugs(agent),
                agent.wakeCooldownSeconds());
    }

    private static String blankToNull(final String value) {
        if (Objects.isNull(value) || value.isBlank()) {
            return null;
        }
        return value;
    }
}
