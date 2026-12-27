package tabletop.bridge;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.util.Random;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** An all-AI game through the real bridge: EngineTest assetsDir port format players skill seed minutes [deck;deck..] */
public final class EngineTest {
    static volatile int updates, turn, badMessages;
    static volatile long bytes, peakHeap;
    static volatile String result = "TIMEOUT", decks = "";
    static final java.util.Map<String, java.util.Set<String>> kinds = new java.util.TreeMap<>();
    static long mb(final long b) { return b >> 20; }
    static long heap() {
        final Runtime r = Runtime.getRuntime();
        final long u = r.totalMemory() - r.freeMemory();
        if (u > peakHeap) peakHeap = u;
        return u;
    }
    static void mem(final String what) {
        final long before = heap();
        System.gc();
        System.out.println("[test] " + what + ": heap " + mb(before) + " MB, after gc " + mb(heap()) + " MB, total " + mb(Runtime.getRuntime().totalMemory()) + " MB");
    }
    public static void main(final String[] a) throws Exception {
        System.setProperty("forge.assets", a[0]);
        System.setProperty("bridge.port", a[1]);
        System.setProperty("bridge.dev", "true");
        if (System.getenv("MEMO") != null) System.setProperty("forge.staticMemo", "on");
        final long t0 = System.currentTimeMillis();
        BridgeMain.main(new String[0]);
        System.out.println("[test] engine up in " + (System.currentTimeMillis() - t0) + " ms");
        mem("loaded");
        if (a[2].equals("serve")) { Thread.sleep(Long.MAX_VALUE); }
        forge.util.MyRandom.setRandom(new Random(Long.parseLong(a[5])));
        final CountDownLatch done = new CountDownLatch(1);
        final Client.Pipe pipe = new Client.Pipe() {
            public boolean isOpen() { return true; }
            public boolean remote() { return false; }
            public void send(final String s) {
                bytes += s.length();
                final JsonObject m;
                try { m = JsonParser.parseString(s).getAsJsonObject(); } catch (final RuntimeException e) { badMessages++; return; }
                final String t = m.get("type").getAsString();
                if (t.equals("starting")) { decks = m.get("decks").toString(); System.out.println("[test] decks " + decks); }
                else if (t.equals("notice")) {
                    System.out.println("[test] notice " + s);
                    if (s.contains("gameFinished")) { result = s; done.countDown(); }
                } else if (t.equals("update")) {
                    updates++;
                    if (m.has("events")) for (final com.google.gson.JsonElement e : m.getAsJsonArray("events")) {
                        final JsonObject o = e.getAsJsonObject();
                        kinds.computeIfAbsent(o.get("event").getAsString(), k -> new java.util.TreeSet<>()).addAll(o.keySet());
                    }
                    final JsonObject st = m.has("state") && m.get("state").isJsonObject() ? m.getAsJsonObject("state") : null;
                    if (st == null) return;
                    if (st.has("turn") && st.get("turn").getAsInt() != turn) { turn = st.get("turn").getAsInt(); System.out.println("[test] turn " + turn + " at " + (System.currentTimeMillis() - t0) / 1000 + " s, heap " + mb(heap()) + " MB"); }
                    if (st.has("gameOver") && st.get("gameOver").getAsBoolean()) { result = "winner " + st.get("winner"); done.countDown(); }
                }
            }
        };
        final JsonObject start = new JsonObject();
        start.addProperty("type", "start");
        start.addProperty("format", a[2]);
        start.addProperty("players", Integer.parseInt(a[3]));
        start.addProperty("skill", a[4]);
        start.addProperty("allAi", true);
        if (a.length > 7) {
            final com.google.gson.JsonArray ds = new com.google.gson.JsonArray();
            for (final String d : a[7].split(";")) { final JsonObject o = new JsonObject(); o.addProperty("precon", d); ds.add(o); }
            start.add("decks", ds);
        }
        final long g0 = System.currentTimeMillis();
        Hub.text(pipe, start.toString());
        done.await(Long.parseLong(a[6]), TimeUnit.MINUTES);
        System.out.println("[test] ROLLOUTS " + forge.ai.simulation.FlatMonteCarloPicker.getTotalRollouts() + " failures " + forge.ai.simulation.FlatMonteCarloPicker.getTotalFailures() + "\n[test] events " + kinds + "\n[test] RESULT " + result + " | turn " + turn + " | game " + (System.currentTimeMillis() - g0) / 1000 + " s | updates " + updates + ", " + (bytes >> 10) + " KB, bad " + badMessages + " | peak heap seen " + mb(peakHeap) + " MB");
        mem("after the game");
        if (System.getProperty("engine.keepRunning") == null) System.exit(0);
    }
}
