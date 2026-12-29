package tabletop.bridge;

import forge.ai.AiController;
import forge.ai.PlayerControllerAi;
import forge.game.Game;
import forge.game.player.Player;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * How savvy the AI opponents are, chosen for the table on the setup screen (or the online lobby). Every level is
 * Forge's own AI; what changes is how hard it thinks and how sharply it picks its targets:
 * <ul>
 *   <li>Easy: Forge's hand-written play alone, no look-ahead; removal, counterspells and attacks go by Forge's
 *       own judgement (no salt scores, no threat ranking).</li>
 *   <li>Medium: the look-ahead at Forge's ordinary budget; removal and counterspells weigh salt scores, and
 *       attacks lean toward the biggest threat but still loosely.</li>
 *   <li>Hard (the default, the AI as it was before levels existed, plus the threat ranking): the look-ahead at
 *       Forge's desktop maximum; attacks, burn, drain and discard go at the biggest threat.</li>
 *   <li>Expert: Forge's Hardest judgement (it plays safe sooner) with a bigger search than the desktop maximum
 *       (Expert.ai), and attacks always at the top threat.</li>
 * </ul>
 * A gameplan's stance (aggressive, defensive) still picks its own profile; the level sets the rest.
 */
enum AiSkill {
    EASY("Default", false, false, -1, false),
    MEDIUM("Default", true, false, -1, false),
    HARD("Default", true, true, 12, true),
    EXPERT("Expert", true, true, 0, true);

    /** Forge's AI profile (res/ai/*.ai) */
    final String profile;
    /** whether the look-ahead (flat Monte Carlo) runs at all */
    final boolean lookAhead;
    /** whether it runs at Forge's desktop maximum, not the profile's own budget */
    final boolean maximum;
    /** how far below the top threat another opponent may be and still be attacked (points; -1: Forge's own, widening) */
    final int attackTolerance;
    /** whether burn, drain and discard go at the biggest threat rather than the lowest life total */
    final boolean targetsByThreat;

    AiSkill(final String profile, final boolean lookAhead, final boolean maximum, final int attackTolerance, final boolean targetsByThreat) {
        this.profile = profile;
        this.lookAhead = lookAhead;
        this.maximum = maximum;
        this.attackTolerance = attackTolerance;
        this.targetsByThreat = targetsByThreat;
    }

    static final AiSkill DEFAULT = HARD;

    /**
     * -Dbridge.lightBots=true: the look-ahead at Forge's limits for a phone (about 0.6 s a decision and 2.5 s a turn), not
     * the desktop maximum's 1.5 s and 6 s: it's most of the engine's work, and so most of its heat.
     */
    private static final boolean LIGHT = Boolean.getBoolean("bridge.lightBots");

    /** By name as the client sends it ("easy", "medium", "hard", "expert"); anything else is the default. */
    static AiSkill parse(final String s) {
        if (s == null) return DEFAULT;
        try {
            return valueOf(s.trim().toUpperCase(Locale.ROOT));
        } catch (final IllegalArgumentException e) {
            return DEFAULT;
        }
    }

    String id() {
        return name().toLowerCase(Locale.ROOT);
    }

    /** whether removal and counterspells weigh salt scores and damage dealt (RemovalJudge) */
    boolean weighsThreats() {
        return this != EASY;
    }

    // ---- who plays at which level ------------------------------------------------------------------

    /**
     * Each AI seat's level, by player name (seat names are unique at a table, and the look-ahead's copies of the
     * game keep them, so its imagined turns are played at the same level).
     */
    private static final Map<String, AiSkill> SEATS = new ConcurrentHashMap<>();

    /** A new table: forget the last one's levels. */
    static void reset() {
        SEATS.clear();
    }

    static void seat(final String name, final AiSkill skill) {
        SEATS.put(name, skill);
    }

    /** The level of an AI player (people, and anyone not seated as an AI, count as the default). */
    static AiSkill of(final Player p) {
        return p == null ? DEFAULT : SEATS.getOrDefault(p.getName(), DEFAULT);
    }

    /** Puts every AI at the table to its level's look-ahead, once the game has its players. */
    static void apply(final Game game) {
        if (LIGHT) game.AI_FLAT_MONTE_CARLO_LITE = true;
        for (final Player p : game.getPlayers()) {
            if (!(p.getController() instanceof PlayerControllerAi pc)) continue;
            final AiSkill skill = of(p);
            final AiController ai = pc.getAi();
            ai.setFlatMonteCarloOverride(skill.lookAhead);
            ai.setFlatMonteCarloMaxOverride(skill.maximum && !LIGHT);
            final String profile = pc.getLobbyPlayer() instanceof forge.ai.LobbyPlayerAi lp ? lp.getAiProfile() : "?";
            System.out.println("[skill] " + p.getName() + " plays at " + skill.id() + " (profile " + profile + ")");
        }
    }
}
