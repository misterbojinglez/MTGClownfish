package tabletop.bridge;

import forge.game.Game;
import forge.game.event.GameEvent;
import forge.game.event.GameEventCardStatsChanged;
import forge.game.event.GameEventPlayerPriority;
import forge.game.event.GameEventTurnBegan;
import forge.game.player.PlayerView;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Where a game's time goes, one line in the engine log per turn, so a sluggish game can be read afterwards:
 * <pre>[perf] turn 21 (Dorian) 97.0 s: Dorian 61.2 s, Quill 9.8 s, Seraphine 8.1 s, You 4.0 s, between priorities 2.3 s
 *        | your priority checks 3.1 s (38×, slowest 0.41 s) | table updates 6.2 s (55×, slowest 0.38 s)
 *        | 1,804 events, cards' stats re-sent 61,220 times (re-applying static abilities)</pre>
 * Each player's figure is the time they held priority: for an AI, its thinking (attack and block decisions count
 * to whoever last had priority, usually the active player); for you, the time the game waited on you, which
 * includes the bridge's own checks of what you could do (shown separately). "Between priorities" is the engine
 * resolving and moving between steps. Table updates are the time spent building and sending what the table shows.
 * Turns under a second are left out.
 */
final class Perf {
    private Perf() { }

    private static Game game;
    private static int turn;
    private static String turnOwner = "";
    private static long turnStart;
    /** who holds priority now, and since when */
    private static String holder;
    private static long since;
    private static final Map<String, Long> held = new LinkedHashMap<>();
    private static long between;
    private static long checks;
    private static int checkCount;
    private static long checkMax;
    private static long updates;
    private static int updateCount;
    private static long updateMax;
    private static int events;
    private static long statCards;

    /** Every game event (game thread): who holds priority, and the turn boundaries. */
    static synchronized void onEvent(final Game g, final GameEvent e) {
        final long now = System.nanoTime();
        if (g != game) {
            game = g;
            reset(now, 0, "");
            holder = null;
        }
        events++;
        if (e instanceof GameEventCardStatsChanged s && s.cards() != null) statCards += s.cards().size();
        if (e instanceof GameEventTurnBegan t) {
            charge(now);
            report(now);
            reset(now, t.turnNumber(), name(t.turnOwner()));
            holder = null;
        } else if (e instanceof GameEventPlayerPriority p) {
            charge(now);
            holder = name(p.priority());
        }
    }

    /** The time since the last change, to whoever held priority (or to the engine, between priorities). */
    private static void charge(final long now) {
        final long d = now - since;
        if (holder == null) between += d;
        else held.merge(holder, d, Long::sum);
        since = now;
    }

    /** Your priority: the bridge's own look at what you could do, before Forge asks you (BridgeHumanPlayer). */
    static synchronized void check(final long nanos) {
        checks += nanos;
        checkCount++;
        checkMax = Math.max(checkMax, nanos);
    }

    /** Building and sending one update of the table (SocketGuiGame). */
    static synchronized void update(final long nanos) {
        updates += nanos;
        updateCount++;
        updateMax = Math.max(updateMax, nanos);
    }

    private static void reset(final long now, final int t, final String owner) {
        turn = t;
        turnOwner = owner;
        turnStart = now;
        since = now;
        held.clear();
        between = checks = checkMax = updates = updateMax = statCards = 0;
        checkCount = updateCount = events = 0;
    }

    private static void report(final long now) {
        final double total = (now - turnStart) / 1e9;
        if (turn <= 0 || total < 1) return;
        final StringBuilder sb = new StringBuilder();
        sb.append(String.format(Locale.ROOT, "[perf] turn %d (%s) %.1f s:", turn, turnOwner, total));
        held.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .forEach(x -> sb.append(String.format(Locale.ROOT, " %s %.1f s,", x.getKey(), x.getValue() / 1e9)));
        sb.append(String.format(Locale.ROOT, " between priorities %.1f s", between / 1e9));
        if (checkCount > 0) sb.append(String.format(Locale.ROOT, " | your priority checks %.1f s (%d×, slowest %.2f s)", checks / 1e9, checkCount, checkMax / 1e9));
        if (updateCount > 0) sb.append(String.format(Locale.ROOT, " | table updates %.1f s (%d×, slowest %.2f s)", updates / 1e9, updateCount, updateMax / 1e9));
        sb.append(String.format(Locale.ROOT, " | %,d events, cards' stats re-sent %,d times", events, statCards));
        System.out.println(sb);
    }

    private static String name(final PlayerView p) {
        return p == null ? "?" : p.getName();
    }
}
