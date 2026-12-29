package tabletop.ios;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.SimpleTimeZone;
import java.util.TimeZone;
import org.robovm.apple.foundation.NSBundle;
import org.robovm.apple.foundation.NSTimeZone;
import tabletop.bridge.BridgeMain;
import tabletop.bridge.NativeLink;

/**
 * The Java half of the iPhone app: Forge with the bridge, and what the page says handed on to it. The app itself, its
 * screen and its page are shell/Shell.m, which starts this on a thread of its own; nothing here may run on the main
 * thread (shell/collector.c says why).
 */
public final class App {
    private App() { }

    /** What the page says next, waiting for it. */
    private static native byte[] next();
    /** The engine is ready for the page. */
    private static native void opened();
    /** Something for the page. */
    private static native void send(byte[] text);

    public static void main(final String[] args) throws Exception {
        final List<String> asked = Arrays.asList(args);
        final NSTimeZone z = NSTimeZone.getSystemTimeZone();
        TimeZone.setDefault(new SimpleTimeZone((int) z.getSecondsFromGMT() * 1000, z.getName()));
        final String docs = System.getenv("HOME") + "/Documents";
        // (Forge keeps its settings under the home folder)
        System.setProperty("user.home", docs);
        System.setProperty("forge.assets", NSBundle.getMainBundle().getBundlePath());
        System.setProperty("bridge.port", "0");
        // (the bots' look-ahead at a phone's limits: most of the engine's work, and so of its heat)
        System.setProperty("bridge.lightBots", "true");
        System.setProperty("bridge.logs", docs + "/logs");
        // the last run's log, in the Files app; from Xcode's tools (--console) it goes there instead
        if (!asked.contains("--console")) {
            final PrintStream out = new PrintStream(new FileOutputStream(new File(docs, "log.txt")), true, "UTF-8");
            System.setOut(out);
            System.setErr(out);
        }
        final Thread engine = new Thread(null, App::engine, "engine", 8L << 20);
        engine.start();
        engine.join();
    }

    private static void engine() {
        try {
            BridgeMain.main(new String[0]);
            // (what the page has said meanwhile has waited)
            while (true) {
                final String text = new String(next(), StandardCharsets.UTF_8);
                if (text.equals("connect")) {
                    NativeLink.open(m -> send(m.getBytes(StandardCharsets.UTF_8)));
                    opened();
                } else if (text.equals("gone")) {
                    NativeLink.close();
                } else if (text.startsWith("log ")) {
                    System.out.println("[page] " + text.substring(4));
                } else {
                    NativeLink.text(text);
                }
            }
        } catch (final Throwable e) {
            e.printStackTrace();
        }
    }
}
