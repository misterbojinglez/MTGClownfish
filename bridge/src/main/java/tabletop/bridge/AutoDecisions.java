package tabletop.bridge;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import forge.localinstance.properties.ForgeConstants;
import forge.localinstance.properties.ForgePreferences;
import forge.model.FModel;
import forge.player.AutoYieldStore;
import forge.player.PersistentAutoDecisionStore;
import forge.player.PlayerControllerHuman;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Remembered answers: "always pass when this ability is on the Stack" (Forge's auto-yield) and "always yes / always
 * no to this optional trigger" (its trigger decisions), set from the table and listed in Settings. Always per
 * ability (every copy of it, whichever card it's on), kept for this game, this session or always, as the player
 * chose in Settings, where the whole feature can be switched off too (nothing remembered then applies).
 *
 * Forge keeps these on the player's lobby entry, which the bridge makes anew for each game; each player's own
 * store lives on their connection instead (Client.yields), so "this session" outlasts a game. "Always" is
 * Forge's own store on disk. Forge reads the scope from one preference, so at an online table the last player to
 * change theirs sets it for everyone.
 */
final class AutoDecisions {
    private AutoDecisions() { }

    /** Settings: whether remembered answers apply, and how long new ones last ("game", "session", "always"). */
    static boolean enabled(final Client c) {
        return !c.options.has("autoDecisions") || c.options.get("autoDecisions").getAsBoolean();
    }

    static String scope(final Client c) {
        final String s = c.options.has("autoDecisionScope") ? c.options.get("autoDecisionScope").getAsString() : "session";
        return switch (s) {
            case "game", "always" -> s;
            default -> "session";
        };
    }

    /** Puts the player's settings into effect (their store, Forge's scope preference) and tells them what's kept. */
    static void apply(final Client c) {
        final boolean on = enabled(c);
        c.yields.setDisabled(!on);
        c.yields.setTriggerDecisionsDisabled(!on);
        FModel.getPreferences().setPref(ForgePreferences.FPref.UI_AUTO_DECISION_MODE, switch (scope(c)) {
            // one game is one match here (games per match: 1)
            case "game" -> ForgeConstants.AUTO_DECISION_PER_ABILITY;
            case "always" -> ForgeConstants.AUTO_DECISION_PER_ABILITY_INSTALL;
            default -> ForgeConstants.AUTO_DECISION_PER_ABILITY_SESSION;
        });
        send(c);
    }

    /** A new game: what was kept for the last game only goes. */
    static void newGame(final Client c) {
        c.yields.onGameEnd(true);
    }

    private static AutoYieldStore.Tier tier(final Client c) {
        return "game".equals(scope(c)) ? AutoYieldStore.Tier.MATCH : AutoYieldStore.Tier.SESSION;
    }

    private static PlayerControllerHuman controller(final Client c) {
        final SocketGuiGame gui = c.gui;
        return gui != null && gui.getGameController() instanceof PlayerControllerHuman pch ? pch : null;
    }

    /** Always pass (or stop passing) when an ability with this key is on the Stack. */
    static void setYield(final Client c, final String key, final boolean on) {
        final PlayerControllerHuman pch = controller(c);
        // through the controller when in a game, so a yield set while that ability is on top passes at once
        if (pch != null) pch.setShouldAutoYield(key, on, true);
        else if ("always".equals(scope(c))) PersistentAutoDecisionStore.get().setYield(AutoYieldStore.abilitySuffix(key), on);
        else c.yields.setYield(tier(c), AutoYieldStore.abilitySuffix(key), on);
        send(c);
    }

    /** Always answer this optional trigger yes ("accept"), no ("decline"), or ask again ("ask"). */
    static void setTrigger(final Client c, final String key, final String decision) {
        final AutoYieldStore.TriggerDecision d = switch (decision) {
            case "accept" -> AutoYieldStore.TriggerDecision.ACCEPT;
            case "decline" -> AutoYieldStore.TriggerDecision.DECLINE;
            default -> AutoYieldStore.TriggerDecision.ASK;
        };
        final PlayerControllerHuman pch = controller(c);
        // through the controller when in a game, so the prompt being answered right now is answered too
        if (pch != null) pch.setTriggerDecision(key, d, true);
        else if ("always".equals(scope(c))) PersistentAutoDecisionStore.get().setTriggerDecision(AutoYieldStore.abilitySuffix(key), d);
        else c.yields.setTriggerDecision(tier(c), AutoYieldStore.abilitySuffix(key), d);
        send(c);
    }

    /** Forgets everything kept at the current scope. */
    static void clear(final Client c) {
        for (final String k : yields(c)) setYieldQuiet(c, k);
        for (final Map.Entry<String, AutoYieldStore.TriggerDecision> e : triggers(c)) {
            if ("always".equals(scope(c))) PersistentAutoDecisionStore.get().setTriggerDecision(e.getKey(), AutoYieldStore.TriggerDecision.ASK);
            else c.yields.setTriggerDecision(tier(c), e.getKey(), AutoYieldStore.TriggerDecision.ASK);
        }
        send(c);
    }

    private static void setYieldQuiet(final Client c, final String storedKey) {
        if ("always".equals(scope(c))) PersistentAutoDecisionStore.get().setYield(storedKey, false);
        else c.yields.setYield(tier(c), storedKey, false);
    }

    private static List<String> yields(final Client c) {
        final List<String> out = new ArrayList<>();
        final Iterable<String> src = "always".equals(scope(c)) ? PersistentAutoDecisionStore.get().getYields() : c.yields.getYields(tier(c));
        for (final String k : src) out.add(k);
        return out;
    }

    private static List<Map.Entry<String, AutoYieldStore.TriggerDecision>> triggers(final Client c) {
        final List<Map.Entry<String, AutoYieldStore.TriggerDecision>> out = new ArrayList<>();
        final Iterable<Map.Entry<String, AutoYieldStore.TriggerDecision>> src = "always".equals(scope(c))
                ? PersistentAutoDecisionStore.get().getAutoTriggers() : c.yields.getAutoTriggers(tier(c));
        for (final Map.Entry<String, AutoYieldStore.TriggerDecision> e : src) out.add(Map.entry(e.getKey(), e.getValue()));
        return out;
    }

    /** What's kept at the current scope, for the Stack panel's marks and the list in Settings. */
    static void send(final Client c) {
        final JsonObject o = new JsonObject();
        o.addProperty("type", "autoDecisions");
        o.addProperty("enabled", enabled(c));
        o.addProperty("scope", scope(c));
        final JsonArray ys = new JsonArray();
        for (final String k : yields(c)) ys.add(k);
        o.add("yields", ys);
        final JsonArray ts = new JsonArray();
        for (final Map.Entry<String, AutoYieldStore.TriggerDecision> e : triggers(c)) {
            if (e.getValue() == AutoYieldStore.TriggerDecision.ASK) continue;
            final JsonObject t = new JsonObject();
            t.addProperty("key", e.getKey());
            t.addProperty("decision", e.getValue() == AutoYieldStore.TriggerDecision.ACCEPT ? "accept" : "decline");
            ts.add(t);
        }
        o.add("triggers", ts);
        c.send(o);
    }
}
