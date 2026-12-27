package tabletop.bridge;

import forge.game.Game;
import forge.game.event.GameEvent;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import java.util.List;
import java.util.Set;

/** The iPhone app's stand-in for the bridge's TableTalk: there is no Tabletalk on a phone. */
final class TableTalk {
    static void begin(final Game game, final List<Client> people, final Set<String> ais, final String key) { }
    static void end() { }
    static void resend(final Client c) { }
    static void onChat(final Client c, final String raw) { }
    static void onOffer(final Client c, final int id, final boolean accept) { }
    static void onEvent(final Game g, final GameEvent event) { }
    static void onCounter(final Game g) { }
    static boolean forbidsAttack(final Player ai, final Player defender) { return false; }
    static boolean forbidsTarget(final Player ai, final SpellAbility sa) { return false; }
    static Player urgedAt(final Player ai) { return null; }
}
