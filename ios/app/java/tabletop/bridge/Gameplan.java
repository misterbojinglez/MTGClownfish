package tabletop.bridge;

import forge.deck.Deck;
import java.io.IOException;
import java.util.List;
import java.util.Optional;

/** The iPhone app's stand-in for the bridge's Gameplan: the Claude API library isn't in the app, so there are no plans. */
public final class Gameplan {
    public record Plan(String summary, String stance, boolean tokensAreFodder, List<CardHint> cards) { }
    public record CardHint(String name, int castPriority, int value, int sacrificeFodder, int discardFodder, boolean castBeforeCombat, boolean protect, boolean engine) { }
    public static final class GameplanException extends Exception {
        public final boolean noKey;
        GameplanException(final String message, final boolean noKey) { super(message); this.noKey = noKey; }
    }
    public static Optional<Plan> cached(final Deck deck, final String gameplan) { return Optional.empty(); }
    public static Plan make(final Deck deck, final String gameplan, final String apiKey) throws GameplanException { throw new GameplanException("Gameplans aren't available here.", false); }
    public static Plan parse(final String json) throws IOException { throw new IOException("unavailable"); }
}
