package tabletop.bridge;

import forge.game.Game;
import forge.game.card.Card;
import forge.game.player.Player;
import forge.item.IPaperCard;
import forge.item.PaperCard;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The printing each card of a deck is shown as: the one its pasted list named (Moxfield's "1 Sol Ring (CMM) 464
 * *F*"), set code and collector number as Scryfall knows them, with its foil or etched finish. A printing Forge
 * doesn't have (a promo, a Secret Lair drop) still shows, though Forge plays the card under another of its
 * printings. Cards no list names a printing for show the printing Forge dealt them (a precon's own).
 *
 * The printings are pinned to the game's cards by id once the game's zones are filled, in order, copy by copy,
 * so ten Islands from three printings stay the art they were listed as wherever they go. Tokens and copies are
 * never pinned: a token Sol Ring made by a copy effect isn't one of the deck's cards.
 */
final class Printings {
    record Printing(String set, String cn, boolean foil, boolean etched, Set<String> names) { }

    /** a printing a list line asked for (set and number may be missing: "1 Sol Ring *F*" is a foil of any printing) */
    private record Wanted(String set, String cn, boolean foil, boolean etched) { }

    /** per seat (player name): the printings its list asked for, by card name (front face, lower case), in list order */
    private static final Map<String, Map<String, List<Wanted>>> BY_SEAT = new ConcurrentHashMap<>();
    /** card id → the printing it's shown as */
    private static final Map<Integer, Printing> PINNED = new ConcurrentHashMap<>();
    /** the game the pins are for */
    private static volatile Game pinnedFor;

    private Printings() { }

    /** A new game: nothing pinned, no lists. */
    static void reset() {
        BY_SEAT.clear();
        PINNED.clear();
        pinnedFor = null;
    }

    /** "1 Sol Ring (CMM) 464 *F*", "1x Island [UNF:236]", "1 Sol Ring *E*": count, name, printing, finish. */
    private static final java.util.regex.Pattern LINE = java.util.regex.Pattern.compile(
            "^\\s*(\\d+)x?\\s+(.+?)(?:\\s+(?:\\(([A-Za-z0-9]{2,8})\\)(?:\\s+([^\\s*#^]+))?|\\[([A-Za-z0-9]{2,8})(?::([^\\]]+))?\\]))?((?:\\s+(?:\\*[A-Za-z]\\*|#\\S+|\\^[^^]*\\^))*)\\s*$");

    /** The printings a seat's pasted list asks for. */
    static void seat(final String player, final String list) {
        if (player == null || list == null) return;
        final Map<String, List<Wanted>> wanted = new HashMap<>();
        for (final String raw : list.replace("\r\n", "\n").replace('\r', '\n').split("\n")) {
            final java.util.regex.Matcher m = LINE.matcher(raw);
            if (!m.matches()) continue;
            final String set = m.group(3) != null ? m.group(3) : m.group(5);
            final String cn = m.group(3) != null ? m.group(4) : m.group(6);
            final String marks = m.group(7) == null ? "" : m.group(7);
            final boolean etched = marks.contains("*E*");
            final boolean foil = etched || marks.contains("*F*");
            if (set == null && !foil) continue;
            final Wanted w = new Wanted(set == null ? null : set.toLowerCase(), cn, foil, etched);
            final List<Wanted> copies = wanted.computeIfAbsent(key(m.group(2)), k -> new java.util.ArrayList<>());
            for (int i = Integer.parseInt(m.group(1)); i > 0; i--) copies.add(w);
        }
        if (!wanted.isEmpty()) BY_SEAT.put(player, wanted);
    }

    /** The front face, lower case: Moxfield writes "Delver of Secrets // Insectile Aberration" (or " / "). */
    private static String key(final String name) {
        return name.split("\\s+//?\\s+")[0].strip().toLowerCase();
    }

    /** Pins every card of the game to its printing. Game thread only; once per game, after its zones are filled. */
    static void pin(final Game game) {
        if (game == null || pinnedFor == game) return;
        synchronized (Printings.class) {
            if (pinnedFor == game) return;
            // the libraries aren't dealt yet: wait for them
            if (game.getPlayers().stream().allMatch(p -> p.getZone(forge.game.zone.ZoneType.Library).isEmpty())) return;
            for (final Player p : game.getPlayers()) {
                final Map<String, Deque<Wanted>> left = new HashMap<>();
                // the copies of a card listed under several printings get them in no particular order (pinning
                // happens once the opening hand is dealt, and going zone by zone would hand it the last listed)
                BY_SEAT.getOrDefault(p.getName(), Map.of()).forEach((k, v) -> {
                    final List<Wanted> mixed = new java.util.ArrayList<>(v);
                    java.util.Collections.shuffle(mixed);
                    left.put(k, new ArrayDeque<>(mixed));
                });
                // the command zone first, so a commander listed apart from its deck gets its own line's printing
                for (final forge.game.zone.ZoneType z : List.of(forge.game.zone.ZoneType.Command, forge.game.zone.ZoneType.Library,
                        forge.game.zone.ZoneType.Hand, forge.game.zone.ZoneType.Sideboard)) {
                    for (final Card c : p.getCardsIn(z)) {
                        if (c.isToken() || c.getOwner() != p || PINNED.containsKey(c.getId())) continue;
                        final Printing pr = printing(c, left.get(key(c.getName())));
                        if (pr != null) PINNED.put(c.getId(), pr);
                    }
                }
            }
            pinnedFor = game;
        }
    }

    private static Printing printing(final Card c, final Deque<Wanted> wanted) {
        final Set<String> names = new HashSet<>();
        for (final forge.card.CardStateName s : c.getStates()) {
            names.add(c.getState(s).getName());
        }
        final IPaperCard ip = c.getPaperCard();
        final PaperCard pc = ip instanceof PaperCard p ? p : null;
        String set = null;
        String cn = null;
        if (pc != null) {
            final forge.card.CardEdition ed = forge.StaticData.instance().getEditions().get(pc.getEdition());
            set = ed != null ? ed.getScryfallCode() : pc.getEdition().toLowerCase();
            cn = pc.getCollectorNumber();
            if (cn != null && (cn.isBlank() || cn.equals(IPaperCard.NO_COLLECTOR_NUMBER))) cn = null;
        }
        boolean foil = pc != null && pc.isFoil();
        boolean etched = false;
        final Wanted w = wanted == null ? null : wanted.poll();
        if (w != null) {
            if (w.set() != null) {
                set = w.set();
                cn = w.cn();
            }
            foil = w.foil();
            etched = w.etched();
        }
        return set == null ? null : new Printing(set, cn, foil, etched, names);
    }

    /** The printing a card is shown as, while it shows one of its own faces (not a copy of something else). */
    static Printing of(final int cardId, final String shownName) {
        final Printing p = PINNED.get(cardId);
        return p != null && shownName != null && p.names().contains(shownName) ? p : null;
    }
}
