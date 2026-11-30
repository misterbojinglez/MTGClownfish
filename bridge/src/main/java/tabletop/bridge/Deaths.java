package tabletop.bridge;

import com.google.gson.JsonObject;
import forge.game.Game;
import forge.game.card.Card;
import forge.game.card.CardView;
import forge.game.event.GameEvent;
import forge.game.event.GameEventCardChangeZone;
import forge.game.event.GameEventCardDamaged;
import forge.game.event.GameEventSpellResolved;
import forge.game.event.GameEventTurnBegan;
import forge.game.phase.PhaseType;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Which creatures were killed by a spell or an effect rather than in combat, and the colours of what killed them,
 * for the client's ghostly skull. A creature going from the battlefield to the graveyard was killed by:
 * <ul>
 *   <li>the spell or ability resolving as it went (Murder, an edict, a fight, "sacrifice it at end of turn");</li>
 *   <li>otherwise the last damage it was dealt this turn: none of it for combat damage (no skull), the source's
 *       colours for any other (Lightning Bolt, a pinger);</li>
 *   <li>otherwise, a creature with no toughness left, the spell or ability that resolved last in this step (a
 *       -X/-X effect, which kills once it has resolved).</li>
 * </ul>
 * Anything else (sacrificed to pay a cost, the legend rule) gets no skull. Runs on the game thread, from the match's
 * event subscriber, before the event is sent: the zone change goes out tagged with {@code "slain": "<colours>"}.
 */
final class Deaths {
    private Deaths() { }

    private record Damage(boolean combat, String colors) { }

    /** card id → the last damage it was dealt this turn */
    private static final Map<Integer, Damage> DAMAGE = new ConcurrentHashMap<>();
    /** card id → the colours of what killed it (only for its latest move to the graveyard) */
    private static final Map<Integer, String> SLAIN = new ConcurrentHashMap<>();
    private static volatile String lastResolved;
    private static volatile String lastResolvedWhen;
    private static volatile Game watching;

    static void watch(final Game game, final GameEvent event) {
        if (game == null) return;
        try {
            if (game != watching) {
                DAMAGE.clear();
                SLAIN.clear();
                lastResolved = null;
                watching = game;
            }
            if (event instanceof GameEventTurnBegan) {
                DAMAGE.clear();
            } else if (event instanceof GameEventCardDamaged d && d.card() != null && d.amount() > 0) {
                final PhaseType ph = game.getPhaseHandler().getPhase();
                final boolean combat = game.getStack().getResolvingAbility() == null
                        && (ph == PhaseType.COMBAT_DAMAGE || ph == PhaseType.COMBAT_FIRST_STRIKE_DAMAGE);
                DAMAGE.put(d.card().getId(), new Damage(combat, colors(d.source())));
            } else if (event instanceof GameEventSpellResolved) {
                final SpellAbility sa = game.getStack().getResolvingAbility();
                if (sa != null && sa.getHostCard() != null) {
                    lastResolved = colors(sa.getHostCard());
                    lastResolvedWhen = when(game);
                }
            } else if (event instanceof GameEventCardChangeZone cz && cz.card() != null && cz.from() != null && cz.to() != null
                    && cz.from().zoneType() == ZoneType.Battlefield && cz.to().zoneType() == ZoneType.Graveyard) {
                final String by = killer(game, cz.card());
                if (by == null) SLAIN.remove(cz.card().getId());
                else SLAIN.put(cz.card().getId(), by);
            }
        } catch (final RuntimeException e) {
            // an effect only: never in the way of the game
        }
    }

    /** Tags a zone change to the graveyard with what killed the creature, if a spell or effect did. */
    static void annotate(final JsonObject json, final Object event) {
        if (event instanceof GameEventCardChangeZone cz && cz.card() != null && cz.to() != null
                && cz.to().zoneType() == ZoneType.Graveyard) {
            final String by = SLAIN.get(cz.card().getId());
            if (by != null) json.addProperty("slain", by);
        }
    }

    private static String killer(final Game game, final CardView card) {
        // as it was on the battlefield (in the graveyard it has its printed toughness back, and an animated land is a land)
        final Card lki = lastKnown(game, card.getId());
        final CardView.CardStateView st = card.getCurrentState();
        if (lki != null ? !lki.isCreature() : st == null || !st.isCreature()) return null;
        final SpellAbility resolving = game.getStack().getResolvingAbility();
        if (resolving != null && resolving.getHostCard() != null) return colors(resolving.getHostCard());
        final Damage dmg = DAMAGE.get(card.getId());
        if (dmg != null) return dmg.combat() ? null : dmg.colors();
        final int toughness = lki != null ? lki.getNetToughness() : st.getToughness();
        if (toughness <= 0 && lastResolved != null && when(game).equals(lastResolvedWhen)) return lastResolved;
        return null;
    }

    private static Card lastKnown(final Game game, final int id) {
        final java.util.List<Card> left = game.getLeftBattlefieldThisTurn();
        for (int i = left.size() - 1; i >= 0; i--) {
            if (left.get(i).getId() == id) return left.get(i);
        }
        if (game.getLastStateBattlefield() != null) {
            for (final Card c : game.getLastStateBattlefield()) {
                if (c.getId() == id) return c;
            }
        }
        return null;
    }

    private static String when(final Game game) {
        return game.getPhaseHandler().getTurn() + ":" + game.getPhaseHandler().getPhase();
    }

    private static String colors(final Card c) {
        return c == null || c.getColor() == null ? "" : c.getColor().toString();
    }

    private static String colors(final CardView c) {
        if (c == null || c.getCurrentState() == null || c.getCurrentState().getColors() == null) return "";
        return c.getCurrentState().getColors().toString();
    }
}
