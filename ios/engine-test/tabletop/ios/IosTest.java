package tabletop.ios;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.OutputStream;
import java.io.PrintStream;
import java.util.SimpleTimeZone;
import java.util.TimeZone;
import org.robovm.apple.coregraphics.CGRect;
import org.robovm.apple.foundation.NSAutoreleasePool;
import org.robovm.apple.foundation.NSBundle;
import org.robovm.apple.foundation.NSProcessInfo;
import org.robovm.apple.foundation.NSRange;
import org.robovm.apple.foundation.NSTimeZone;
import org.robovm.apple.dispatch.DispatchQueue;
import org.robovm.apple.uikit.*;
import org.robovm.objc.ObjCClass;
import org.robovm.objc.annotation.CustomClass;

/** The engine test as an app: plays an all-AI Commander game and shows what it measures. */
public class IosTest extends UIApplicationDelegateAdapter {
    static UITextView view;
    static final StringBuilder shown = new StringBuilder();

    static void show(final String line) {
        DispatchQueue.getMainQueue().async(() -> {
            shown.append(line).append('\n');
            if (view != null) { view.setText(shown.toString()); view.scrollRangeToVisible(new NSRange(shown.length() - 1, 1)); }
        });
    }

    /** Everything to the log file in Documents; the test's own lines to the screen as well. */
    static final class Tee extends OutputStream {
        private final ByteArrayOutputStream line = new ByteArrayOutputStream();
        private final OutputStream file;
        Tee(final OutputStream file) { this.file = file; }
        @Override public synchronized void write(final int b) throws java.io.IOException {
            file.write(b);
            if (b != '\n') { line.write(b); return; }
            file.flush();
            final String s = line.toString("UTF-8");
            line.reset();
            if (s.startsWith("[test]") || s.contains("Error") || s.contains("Exception") || s.startsWith("\tat ")) show(s);
        }
    }

    @CustomClass("EngineSceneDelegate")
    public static class Scene extends UIWindowSceneDelegateAdapter {
        private UIWindow window;
        @Override public void willConnect(final UIScene scene, final UISceneSession session, final UISceneConnectionOptions options) {
            window = new UIWindow((UIWindowScene) scene);
            final UIViewController c = new UIViewController();
            final CGRect b = window.getBounds();
            view = new UITextView(new CGRect(8, 60, b.getWidth() - 16, b.getHeight() - 90));
            view.setEditable(false);
            view.setFont(UIFont.getSystemFont(12));
            view.setText(shown.toString());
            c.getView().setBackgroundColor(UIColor.white());
            c.getView().addSubview(view);
            window.setRootViewController(c);
            window.makeKeyAndVisible();
            UIApplication.getSharedApplication().setIdleTimerDisabled(true);
        }
        @Override public UIWindow getWindow() { return window; }
        @Override public void setWindow(final UIWindow w) { window = w; }
    }

    @Override public boolean didFinishLaunching(final UIApplication app, final UIApplicationLaunchOptions options) {
        final Thread t = new Thread(null, () -> {
            try {
                final NSProcessInfo p = NSProcessInfo.getSharedProcessInfo();
                show("Memory " + (p.getPhysicalMemory() >> 20) + " MB, " + p.getActiveProcessorCount() + " cores. Loading the engine...");
                tabletop.bridge.EngineTest.main(new String[] {NSBundle.getMainBundle().getBundlePath(), "7797", "commander", "4", "hard", "7", "12"});
            } catch (final Throwable e) {
                e.printStackTrace();
            }
        }, "engine", 8L << 20);
        t.start();
        return true;
    }

    public static void main(final String[] args) throws Exception {
        final NSTimeZone z = NSTimeZone.getSystemTimeZone();
        TimeZone.setDefault(new SimpleTimeZone((int) z.getSecondsFromGMT() * 1000, z.getName()));
        final String docs = System.getenv("HOME") + "/Documents";
        System.setProperty("user.home", docs);
        System.setProperty("engine.keepRunning", "true");
        final PrintStream out = new PrintStream(new Tee(new java.io.FileOutputStream(new File(docs, "engine-test.log"))), true, "UTF-8");
        System.setOut(out);
        System.setErr(out);
        ObjCClass.getByType(Scene.class);
        try (NSAutoreleasePool pool = new NSAutoreleasePool()) { UIApplication.main(args, null, IosTest.class); }
    }
}
