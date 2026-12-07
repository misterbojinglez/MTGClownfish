package tabletop.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.card.MagicColor;
import forge.game.Game;
import forge.game.card.Card;
import forge.game.event.EventValueChangeType;
import forge.game.event.GameEvent;
import forge.game.event.GameEventManaPool;
import forge.game.event.GameEventTurnBegan;
import forge.game.mana.Mana;
import forge.game.mana.ManaPool;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.Map;

/**
 * Where each bit of mana came from and where it went, for the client's mana flowing from a source into the pool
 * and from the pool into what it pays for. Forge's ManaPool event says only that a player's pool gained or lost
 * some colours; this works out which mana by comparing the pool with what it held at the last event, and tags the
 * event with {@code "flow": [{id, color, from?, to?, refund?}]}:
 * <ul>
 *   <li>Added: {@code from} is the card that made it. Mana handed back when a cast is cancelled comes back from
 *       what it was spent on ({@code refund}, {@code from} that card).</li>
 *   <li>Removed: {@code to} is the card of the spell or ability it paid for (engine patch 0011: the pool says what
 *       it's paying for while the mana leaves), none for mana that left any other way (an undone mana ability).
 *       A test payment (whether a cost could be paid, refunded at once) isn't mana leaving, and isn't tagged.</li>
 * </ul>
 * {@code id} is the same mana in both, so the client can send mana tapped in the middle of paying straight from
 * its source to the spell. Emptying (Cleared) isn't tagged. Runs on the game thread, from the match's event
 * subscriber, before the event is sent.
 */
final class ManaFlow {
    private ManaFlow() { }

    private record Spent(int id, Integer to) { }

    /**
     * each player's pool at the last event: the mana in it, by identity, with the ids the client knows it by (one
     * per copy: a source making several of one colour at once, Sol Ring's {C}{C}, puts the same Mana in twice)
     */
    private static final Map<Player, Map<Mana, Deque<Integer>>> POOLS = new HashMap<>();
    /** mana spent this turn, by identity (a copy each), in case a cancelled cast hands it back */
    private static final Map<Mana, Deque<Spent>> SPENT = new IdentityHashMap<>();
    private static int nextId;
    private static Game watching;
    /** the event just worked out, and its flow, for annotate (called for the same event right after watch) */
    private static Object lastEvent;
    private static JsonArray lastFlow;

    static synchronized void watch(final Game game, final GameEvent event) {
        lastEvent = null;
        lastFlow = null;
        if (game == null) return;
        try {
            if (game != watching) {
                POOLS.clear();
                SPENT.clear();
                watching = game;
            }
            if (event instanceof GameEventTurnBegan) {
                SPENT.clear();
                return;
            }
            if (!(event instanceof GameEventManaPool e) || e.player() == null) return;
            final Player p = game.getPlayer(e.player());
            if (p == null) return;
            final ManaPool pool = p.getManaPool();
            final Map<Mana, Deque<Integer>> was = POOLS.computeIfAbsent(p, k -> new IdentityHashMap<>());
            final Map<Mana, Integer> now = new IdentityHashMap<>();
            for (final Mana m : pool) now.merge(m, 1, Integer::sum);
            final JsonArray flow = new JsonArray();
            if (e.mode() == EventValueChangeType.Added) {
                for (final Map.Entry<Mana, Integer> n : now.entrySet()) {
                    final Mana m = n.getKey();
                    final Deque<Integer> ids = was.computeIfAbsent(m, k -> new ArrayDeque<>());
                    for (int k = ids.size(); k < n.getValue(); k++) {
                        final Deque<Spent> spent = SPENT.get(m);
                        final Spent back = spent == null ? null : spent.pollLast();
                        if (spent != null && spent.isEmpty()) SPENT.remove(m);
                        final int id = back != null ? back.id() : ++nextId;
                        ids.addLast(id);
                        final JsonObject o = entry(id, m);
                        if (back != null) {
                            o.addProperty("refund", true);
                            if (back.to() != null) o.addProperty("from", back.to());
                        } else {
                            final Card src = m.getSourceCard();
                            if (src != null) o.addProperty("from", src.getId());
                        }
                        flow.add(o);
                    }
                }
            } else {
                // only a test (can this be paid?, asked at each of your priorities of every card you might cast): the
                // mana comes straight back, so it's still in the pool as far as anyone can see. Kept as it was, its
                // refund then adds nothing new (followed, it flew into each card in hand and back out of it)
                if (e.mode() == EventValueChangeType.Removed && pool.isPayingTest()) return;
                final SpellAbility paying = pool.getPayingFor();
                final Card host = paying == null ? null : paying.getHostCard();
                final Integer to = host == null ? null : host.getId();
                for (final var it = was.entrySet().iterator(); it.hasNext(); ) {
                    final Map.Entry<Mana, Deque<Integer>> w = it.next();
                    final Mana m = w.getKey();
                    final Deque<Integer> ids = w.getValue();
                    final int left = now.getOrDefault(m, 0);
                    while (ids.size() > left) {
                        final int id = ids.pollLast();
                        // emptied at the end of a step: nothing to show (the pips just go)
                        if (e.mode() != EventValueChangeType.Removed) continue;
                        final JsonObject o = entry(id, m);
                        if (to != null) {
                            o.addProperty("to", to);
                            SPENT.computeIfAbsent(m, k -> new ArrayDeque<>()).addLast(new Spent(id, to));
                        }
                        flow.add(o);
                    }
                    if (ids.isEmpty()) it.remove();
                }
            }
            if (flow.isEmpty()) return;
            lastEvent = event;
            lastFlow = flow;
        } catch (final RuntimeException ex) {
            // an effect only: never in the way of the game
        }
    }

    /** Tags a mana pool event with the flow watch worked out for it. */
    static synchronized void annotate(final JsonObject json, final Object event) {
        if (event == lastEvent && lastFlow != null) json.add("flow", lastFlow.deepCopy());
    }

    private static JsonObject entry(final int id, final Mana m) {
        final JsonObject o = new JsonObject();
        o.addProperty("id", id);
        // the letter the pool's pips are keyed by (Serializer.player), so the client finds this mana's pip
        o.addProperty("color", MagicColor.toShortString(m.getColor()));
        return o;
    }
}
