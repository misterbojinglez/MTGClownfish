package tabletop.bridge;

import com.google.gson.JsonObject;
import forge.game.Game;
import forge.game.event.GameEvent;
import forge.game.event.GameEventGameOutcome;
import forge.game.event.GameEventSpellAbilityCast;
import forge.game.event.GameEventSpellResolved;
import forge.game.event.GameEventTurnPhase;
import forge.game.player.Player;
import forge.game.spellability.SpellAbility;
import forge.game.spellability.SpellAbilityView;
import forge.game.zone.ZoneType;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Loops that would take a person hundreds of clicks to play out (Bloodchief Ascension and Mindcrank milling an
 * opponent out): spotted as the same run of abilities resolving over and over, the person's answers the same each
 * time, someone's life or library shrinking every round. The person is offered to repeat it until it stops; then
 * their optional triggers in it are answered the same way and their priority passed on its abilities, until
 * something changes. Opponents still get priority every time and can answer, so nothing is skipped under the rules:
 * only the person's identical decisions are taken for them.
 *
 * Everything here runs on the game thread (game events and the human controller's decisions), apart from a stop
 * asked for from the table, which is only a flag.
 */
final class LoopWatch {
    /** the longest run of abilities taken for one round of a loop */
    private static final int MAX_PERIOD = 8;
    /** rounds seen before it's offered */
    private static final int ROUNDS_TO_SPOT = 3;
    /** rounds repeated at most in one go (a loop that only gains life never ends) */
    private static final int MAX_ROUNDS = 500;
    private static final int HISTORY = 64;

    private static final Map<Game, LoopWatch> WATCHES = java.util.Collections.synchronizedMap(new java.util.WeakHashMap<>());

    static LoopWatch of(final Game game) {
        return WATCHES.computeIfAbsent(game, LoopWatch::new);
    }

    /** What the table can see of the players at one moment: life, cards in library, out of the game; and the stack's size. */
    private record Snap(int[] life, int[] library, boolean[] lost, int stack) { }

    private final Game game;
    /** what resolved since the chain began (a spell cast or a new step starts a new one), and the table after each */
    private final List<String> sigs = new ArrayList<>();
    private final List<String> names = new ArrayList<>();
    private final List<Snap> snaps = new ArrayList<>();
    /** the person's answers to optional triggers in this chain, and those answered both ways */
    private final Map<String, Boolean> answers = new java.util.HashMap<>();
    private final Set<String> mixed = new java.util.HashSet<>();

    /** the loop found: one round's abilities, and whether it waits to be offered */
    private List<String> cycle;
    private Set<String> loopSigs = Set.of();
    private boolean offerDue;
    /** turned down for this chain */
    private boolean declined;

    /** repeating it for this person */
    private Player owner;
    private SocketGuiGame ownerGui;
    private boolean running;
    private Snap start;
    private int resolvedInRun;
    private long lastStatus;
    private volatile boolean stopAsked;

    private LoopWatch(final Game game) {
        this.game = game;
    }

    // ---- watching the game ---------------------------------------------------------------------------------

    static void onEvent(final Game game, final GameEvent event) {
        try {
            of(game).note(event);
        } catch (final RuntimeException e) {
            System.err.println("[loop] " + e);
        }
    }

    /** The person pressed Stop on the table. */
    static void requestStop(final Game game) {
        final LoopWatch w = WATCHES.get(game);
        if (w != null) w.stopAsked = true;
    }

    /** Repeating a loop now: a question reaching the person means something new came up, so it stops first. */
    static void interrupted(final Game game) {
        final LoopWatch w = game == null ? null : WATCHES.get(game);
        if (w != null && w.running) w.stop("a choice came up");
    }

    static boolean running(final Game game) {
        final LoopWatch w = game == null ? null : WATCHES.get(game);
        return w != null && w.running;
    }

    private void note(final GameEvent event) {
        if (event instanceof GameEventSpellResolved r) {
            resolved(r.spell());
        } else if (event instanceof GameEventSpellAbilityCast c && c.si() != null && !c.si().isTrigger()) {
            // somebody did something (a spell, an activated ability): whatever loop there was is broken
            final String who = c.sa() == null || c.sa().getHostCard() == null ? "a spell" : c.sa().getHostCard().getName();
            if (running) stop(who + " was played");
            reset();
        } else if (event instanceof GameEventTurnPhase) {
            if (running) stop("the game moved on");
            reset();
        } else if (event instanceof GameEventGameOutcome) {
            if (running) stop(null);
            reset();
        }
    }

    private void resolved(final SpellAbilityView v) {
        if (v == null) return;
        final String sig = sig(v);
        if (running) {
            if (!loopSigs.contains(sig)) {
                stop("something else happened");
                return;
            }
            resolvedInRun++;
            final int rounds = rounds();
            if (rounds >= MAX_ROUNDS) {
                stop("it reached " + MAX_ROUNDS + " rounds");
                return;
            }
            final long now = System.currentTimeMillis();
            if (now - lastStatus > 200) {
                lastStatus = now;
                status("running", null);
            }
            return;
        }
        sigs.add(sig);
        names.add(v.getHostCard() == null ? "an ability" : v.getHostCard().getName());
        snaps.add(snap());
        while (sigs.size() > HISTORY) {
            sigs.remove(0);
            names.remove(0);
            snaps.remove(0);
        }
        if (!declined && !offerDue) spot();
    }

    /** The last rounds repeat exactly, the person answered alike each time, and somebody is running out of something. */
    private void spot() {
        final int n = sigs.size();
        for (int p = 1; p <= MAX_PERIOD && p * ROUNDS_TO_SPOT <= n; p++) {
            boolean repeats = true;
            for (int i = n - p * ROUNDS_TO_SPOT; i < n - p && repeats; i++) {
                repeats = sigs.get(i).equals(sigs.get(i + p));
            }
            if (!repeats) continue;
            final List<String> round = List.copyOf(sigs.subList(n - p, n));
            if (round.stream().anyMatch(mixed::contains) || !shrinking(p) || !refilling(p)) return;
            cycle = round;
            loopSigs = Set.copyOf(round);
            offerDue = true;
            return;
        }
    }

    /** Some player's life or library went down in each of the last rounds (period p): it can't go on forever. */
    private boolean shrinking(final int p) {
        final int n = snaps.size();
        final Snap a = snaps.get(n - 1), b = snaps.get(n - 1 - p), c = snaps.get(n - 1 - 2 * p);
        for (int i = 0; i < a.life().length; i++) {
            if (a.life()[i] < b.life()[i] && b.life()[i] < c.life()[i]) return true;
            if (a.library()[i] < b.library()[i] && b.library()[i] < c.library()[i]) return true;
        }
        return false;
    }

    /**
     * The stack is as full at the end of each of the last rounds as at the one before: the loop makes its own next
     * round. A pile that only runs down (Grapeshot's storm copies, ten triggers from one big mill) repeats too, and
     * shrinks a life total, but it ends by itself and isn't offered.
     */
    private boolean refilling(final int p) {
        final int n = snaps.size();
        final int a = snaps.get(n - 1).stack(), b = snaps.get(n - 1 - p).stack(), c = snaps.get(n - 1 - 2 * p).stack();
        return a >= b && b >= c;
    }

    private void reset() {
        sigs.clear();
        names.clear();
        snaps.clear();
        answers.clear();
        mixed.clear();
        cycle = null;
        loopSigs = Set.of();
        offerDue = false;
        declined = false;
    }

    // ---- the person's decisions ----------------------------------------------------------------------------

    /**
     * Before the person is asked anything at a point the loop reaches (an optional trigger, priority): offer to
     * repeat it if one was just spotted, and stop repeating it if they asked to. Call from their controller.
     */
    void beforeDecision(final Player who, final SocketGuiGame gui) {
        if (running && (stopAsked || who != owner)) {
            stop(stopAsked ? "you stopped it" : null);
            return;
        }
        if (running && anyoneOut()) {
            stop(null);
            return;
        }
        if (!offerDue || running || gui == null) return;
        offerDue = false;
        final String caption = describeRound(who);
        final int answer = gui.askLoop("This looks like a loop", caption, List.of("Repeat until it stops", "Keep going by hand"));
        if (answer != 0) {
            declined = true;
            return;
        }
        owner = who;
        ownerGui = gui;
        running = true;
        stopAsked = false;
        start = snap();
        resolvedInRun = 0;
        lastStatus = 0;
        System.out.println("[loop] repeating " + cycle.size() + " abilities: " + label());
        status("running", null);
    }

    /** An optional trigger of the person's: answered as before while the loop repeats, else null (ask them). */
    Boolean triggerAnswer(final Player who, final SpellAbility sa) {
        if (!running || who != owner) return null;
        final String sig = sig(SpellAbilityView.get(sa));
        if (!loopSigs.contains(sig)) {
            stop("something else came up");
            return null;
        }
        return answers.getOrDefault(sig, Boolean.TRUE);
    }

    /** The person answered an optional trigger themselves. */
    void answered(final SpellAbility sa, final boolean yes) {
        final String sig = sig(SpellAbilityView.get(sa));
        final Boolean before = answers.put(sig, yes);
        if (before != null && before != yes) mixed.add(sig);
    }

    /** The person has priority: true to pass it for them (what's on top is the loop's own). */
    boolean passPriority(final Player who) {
        if (!running || who != owner) return false;
        final var top = game.getStack().peek();
        if (top == null) {
            stop(null);
            return false;
        }
        if (!loopSigs.contains(sig(SpellAbilityView.get(top.getSpellAbility())))) {
            stop("something else is on the stack");
            return false;
        }
        return true;
    }

    // ---- telling the table ---------------------------------------------------------------------------------

    private int rounds() {
        return cycle == null || cycle.isEmpty() ? 0 : resolvedInRun / cycle.size();
    }

    private void stop(final String reason) {
        if (!running) return;
        running = false;
        final String summary = summary(start, snap());
        System.out.println("[loop] stopped after " + rounds() + " rounds" + (reason == null ? "" : " (" + reason + ")") + ": " + summary);
        status("done", summary + (reason == null ? "" : " Stopped: " + reason + "."));
        owner = null;
        ownerGui = null;
        stopAsked = false;
        reset();
    }

    private void status(final String state, final String summary) {
        final SocketGuiGame gui = ownerGui;
        if (gui == null) return;
        final JsonObject m = new JsonObject();
        m.addProperty("type", "loop");
        m.addProperty("state", state);
        m.addProperty("label", label());
        m.addProperty("rounds", rounds());
        if (summary != null) m.addProperty("summary", summary);
        gui.loopStatus(m);
    }

    /** The cards in the loop, by name. */
    private String label() {
        final Set<String> cards = new LinkedHashSet<>();
        final int n = names.size();
        if (cycle != null) for (int i = Math.max(0, n - cycle.size()); i < n; i++) cards.add(names.get(i));
        if (cards.isEmpty()) return "A loop";
        final List<String> l = new ArrayList<>(cards);
        return l.size() == 1 ? l.get(0) : String.join(", ", l.subList(0, l.size() - 1)) + " and " + l.get(l.size() - 1);
    }

    /** What one round does, read off the last round seen. */
    private String describeRound(final Player you) {
        final int n = snaps.size();
        final String what = changes(snaps.get(n - 1 - cycle.size()), snaps.get(n - 1), true, you);
        return label() + " keep triggering each other." + (what.isEmpty() ? "" : " Each round " + what + ".")
                + " It runs until someone loses, the loop changes, or someone else acts.";
    }

    private String summary(final Snap from, final Snap to) {
        final String what = changes(from, to, false, owner);
        final int r = rounds();
        return "The loop ran " + r + (r == 1 ? " round" : " rounds") + (what.isEmpty() ? "." : ": " + what + ".");
    }

    /** "Corvin loses 4 life and mills 2 cards, you gain 4 life" (present, for one round) or past, for a summary. */
    private String changes(final Snap from, final Snap to, final boolean present, final Player yourself) {
        final List<Player> players = game.getRegisteredPlayers();
        final List<String> parts = new ArrayList<>();
        for (int i = 0; i < players.size() && i < from.life().length; i++) {
            final Player p = players.get(i);
            final boolean you = p == yourself;
            final String name = you ? "you" : p.getName();
            final List<String> bits = new ArrayList<>();
            final int life = to.life()[i] - from.life()[i];
            final int milled = from.library()[i] - to.library()[i];
            if (life < 0) bits.add((present ? (you ? "lose " : "loses ") : "lost ") + -life + " life");
            if (life > 0) bits.add((present ? (you ? "gain " : "gains ") : "gained ") + life + " life");
            if (milled > 0) bits.add((present ? (you ? "mill " : "mills ") : "milled ") + milled + (milled == 1 ? " card" : " cards"));
            if (!present && to.lost()[i] && !from.lost()[i]) bits.add(you ? "are out of the game" : "is out of the game");
            if (!bits.isEmpty()) parts.add(name + " " + String.join(" and ", bits));
        }
        return String.join(", ", parts);
    }

    private boolean anyoneOut() {
        if (start == null) return false;
        final Snap now = snap();
        for (int i = 0; i < now.lost().length; i++) if (now.lost()[i] && !start.lost()[i]) return true;
        return false;
    }

    private Snap snap() {
        final List<Player> players = game.getRegisteredPlayers();
        final int[] life = new int[players.size()], library = new int[players.size()];
        final boolean[] lost = new boolean[players.size()];
        for (int i = 0; i < players.size(); i++) {
            final Player p = players.get(i);
            life[i] = p.getLife();
            library[i] = p.getCardsIn(ZoneType.Library).size();
            lost[i] = p.hasLost();
        }
        return new Snap(life, library, lost, game.getStack().size());
    }

    /**
     * An ability, the same each time it comes round: its card and what it says, without what set it off this time
     * ("[Zone Changer: Plains (194)]", a card's id), which differs every round.
     */
    private static String sig(final SpellAbilityView v) {
        if (v == null) return "?";
        final String text = String.valueOf(v.getDescription()).replaceAll("\\s*\\[[^\\]]*\\]", "").replaceAll("\\s*\\(\\d+\\)", "").trim();
        return (v.getHostCard() == null ? "-" : String.valueOf(v.getHostCard().getId())) + "|" + text;
    }
}
