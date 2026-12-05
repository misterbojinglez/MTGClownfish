package tabletop.bridge;

import forge.ai.AiOpponents;
import forge.game.card.Card;
import forge.game.player.Player;
import forge.game.zone.ZoneType;

/**
 * Which opponent the AIs turn on at a table of three or more (AiOpponents, engine patch 0010). Forge reads the
 * board and the commander damage dealt; on top of that each opponent counts the threat of the cards on their side
 * (RemovalJudge: the larger of a card's EDHREC salt score and the damage it has dealt the table this game), so a
 * board of Rhystic Study and Smothering Tithe draws attacks and burn before it has done anything, as it would
 * at a real table. How closely an AI follows the ranking is its level's (AiSkill).
 */
final class TableThreat implements AiOpponents.Judge {
    /** points per point of a card's threat (Forge rates a decent creature at about 75 to 200 on this scale) */
    static final int POINTS_PER_THREAT = 35;

    private TableThreat() { }

    static void install() {
        AiOpponents.set(new TableThreat());
    }

    /** The threat of everything on opp's side: their permanents, and their commanders still waiting (at half). */
    static double sideThreat(final Player ai, final Player opp) {
        double sum = 0;
        for (final Card c : opp.getCardsIn(ZoneType.Battlefield)) {
            if (c.isLand() && !c.isCreature()) continue;
            final double t = RemovalJudge.threat(c, ai);
            if (!Double.isNaN(t)) sum += t;
        }
        for (final Card c : opp.getCommanders()) {
            if (c.isInZone(ZoneType.Battlefield)) continue;
            final double t = RemovalJudge.threat(c, ai);
            if (!Double.isNaN(t)) sum += t / 2;
        }
        return sum;
    }

    @Override
    public int extraThreat(final Player ai, final Player opp) {
        if (!AiSkill.of(ai).weighsThreats()) return 0;
        return (int) Math.round(sideThreat(ai, opp) * POINTS_PER_THREAT);
    }

    @Override
    public int attackTolerance(final Player ai) {
        return AiSkill.of(ai).attackTolerance;
    }

    @Override
    public boolean targetsByThreat(final Player ai) {
        return AiSkill.of(ai).targetsByThreat;
    }
}
