package tabletop.bridge;

import com.google.gson.JsonObject;
import forge.game.Game;
import forge.game.card.Card;
import forge.game.event.GameEvent;
import forge.game.event.GameEventCardChangeZone;
import forge.game.spellability.AlternativeCost;
import forge.game.spellability.SpellAbility;
import forge.game.zone.ZoneType;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * What took a permanent off the battlefield, for the client's effects (a portal for an exile, claws or daggers for a
 * destroy, Chaos Warp's swirl, Cyclonic Rift's tornadoes): a card leaving the battlefield while a spell or ability
 * resolves is sent tagged with {@code "cause": {source, name, colors, controller, api, targeted, overloaded}}:
 * <ul>
 *   <li>{@code api}: the part of the spell that moved it (Destroy, ChangeZone, ...), the one targeting it if any;</li>
 *   <li>{@code targeted}: whether that part targeted this very card (Murder, Swords to Plowshares; not a wrath);</li>
 *   <li>{@code overloaded}: the spell was cast for its overload cost (Cyclonic Rift).</li>
 * </ul>
 * A card put onto the battlefield by a resolving spell is tagged the same way (Chaos Warp's revealed permanent).
 * Runs on the game thread, from the match's event subscriber, before the event is sent (as Deaths does).
 */
final class Causes {
    private Causes() { }

    /** card id → the cause of its latest move off (or onto) the battlefield */
    private static final Map<Integer, JsonObject> CAUSE = new ConcurrentHashMap<>();
    private static volatile Game watching;

    static void watch(final Game game, final GameEvent event) {
        if (game == null) return;
        try {
            if (game != watching) {
                CAUSE.clear();
                watching = game;
            }
            if (!(event instanceof GameEventCardChangeZone cz) || cz.card() == null || cz.from() == null || cz.to() == null) return;
            final boolean leaving = cz.from().zoneType() == ZoneType.Battlefield && cz.to().zoneType() != ZoneType.Battlefield;
            final boolean arriving = cz.to().zoneType() == ZoneType.Battlefield && cz.from().zoneType() != ZoneType.Battlefield;
            final int id = cz.card().getId();
            final SpellAbility root = game.getStack().getResolvingAbility();
            if ((!leaving && !arriving) || root == null || root.getHostCard() == null) {
                CAUSE.remove(id);
                return;
            }
            // the part of the spell that targets this card, if one does (a destroy, an exile), else the spell itself
            SpellAbility part = null;
            for (SpellAbility sa = root; sa != null; sa = sa.getSubAbility()) {
                if (sa.usesTargeting() && sa.getTargets() != null && sa.getTargets().getTargetCards().stream().anyMatch(c -> c.getId() == id)) {
                    part = sa;
                    break;
                }
            }
            final Card host = root.getHostCard();
            final JsonObject o = new JsonObject();
            o.addProperty("source", host.getId());
            o.addProperty("name", host.getName());
            o.addProperty("colors", host.getColor() == null ? "" : host.getColor().toString());
            if (root.getActivatingPlayer() != null) o.addProperty("controller", root.getActivatingPlayer().getId());
            final SpellAbility what = part != null ? part : root;
            if (what.getApi() != null) o.addProperty("api", what.getApi().name());
            o.addProperty("targeted", part != null);
            o.addProperty("overloaded", root.isAlternativeCost(AlternativeCost.Overload));
            o.addProperty("ability", !root.isSpell());
            CAUSE.put(id, o);
        } catch (final RuntimeException e) {
            // an effect only: never in the way of the game
        }
    }

    /** Tags a card's move off or onto the battlefield with what moved it, if a resolving spell or ability did. */
    static void annotate(final JsonObject json, final Object event) {
        if (event instanceof GameEventCardChangeZone cz && cz.card() != null) {
            final JsonObject c = CAUSE.get(cz.card().getId());
            if (c != null) json.add("cause", c);
        }
    }
}
