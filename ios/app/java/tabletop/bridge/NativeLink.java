package tabletop.bridge;

import java.util.function.Consumer;

/** The app's page as a client of the bridge: what a browser's WebSocket is to the desktop game, without the socket. */
public final class NativeLink {
    private NativeLink() { }

    private static Client.Pipe pipe;

    /** The page is there (again, if it was reloaded) and the engine is ready for it. */
    public static synchronized void open(final Consumer<String> toPage) {
        close();
        final Client.Pipe p = new Client.Pipe() {
            @Override public void send(final String text) { toPage.accept(text); }
            @Override public boolean isOpen() { return pipe == this; }
            @Override public boolean remote() { return false; }
        };
        pipe = p;
        Hub.opened(p);
        System.out.println("[bridge] page connected");
    }

    public static synchronized void close() {
        final Client.Pipe p = pipe;
        pipe = null;
        if (p != null) Hub.closed(p);
    }

    public static void text(final String text) {
        final Client.Pipe p;
        synchronized (NativeLink.class) { p = pipe; }
        if (p != null) Hub.text(p, text);
    }
}
