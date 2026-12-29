/*
 * The app around the game: a web view with the game's own page (served from the app's files as clownfish://app/), and
 * Java with the rules engine beside it. The app starts at clownfish_entry: Java's own main runs on a thread of its own,
 * so that the main thread, which shows the page's frames, never waits for it (collector.c). What the page and the
 * engine say to each other crosses here: the page's messages wait in a queue that Java reads (App.java), and Java's are
 * handed to the page.
 */
#import <UIKit/UIKit.h>
#import <Vision/Vision.h>
#import <WebKit/WebKit.h>
#import <jni.h>
#import <os/proc.h>
#import <pthread.h>

extern int main(int, char **);
extern void collector_prepare(void);

static WKWebView *web;
static NSMutableArray<NSString *> *said;
static NSCondition *heard;

static void tellEngine(NSString *text) {
  [heard lock];
  [said addObject:text];
  [heard signal];
  [heard unlock];
}

/* (evaluateJavaScript keeps the order it is called in) */
static void toPage(NSString *script) {
  dispatch_async(dispatch_get_main_queue(), ^{ [web evaluateJavaScript:[script stringByAppendingString:@";0"] completionHandler:nil]; });
}

static NSString *argument(NSString *name) {
  for (NSString *a in NSProcessInfo.processInfo.arguments) if ([a hasPrefix:name]) return [a substringFromIndex:name.length];
  return nil;
}

// ---- Java's side: tabletop.ios.App's native methods ----

/* The next thing the page says (UTF-8), waiting for it. */
JNIEXPORT jbyteArray JNICALL Java_tabletop_ios_App_next(JNIEnv *env, jclass c) {
  @autoreleasepool {
    [heard lock];
    while (!said.count) [heard wait];
    NSData *text = [said.firstObject dataUsingEncoding:NSUTF8StringEncoding];
    [said removeObjectAtIndex:0];
    [heard unlock];
    jbyteArray out = (*env)->NewByteArray(env, (jsize)text.length);
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)text.length, text.bytes);
    return out;
  }
}

/* The engine is ready for the page. */
JNIEXPORT void JNICALL Java_tabletop_ios_App_opened(JNIEnv *env, jclass c) {
  @autoreleasepool {
    toPage(@"__engine.open()");
    // --run=, from a test run: a script for the page (base64)
    NSString *run = argument(@"--run=");
    if (run) toPage([[NSString alloc] initWithData:[[NSData alloc] initWithBase64EncodedString:run options:0] encoding:NSUTF8StringEncoding]);
  }
}

/* A message for the page (UTF-8). */
JNIEXPORT void JNICALL Java_tabletop_ios_App_send(JNIEnv *env, jclass c, jbyteArray bytes) {
  @autoreleasepool {
    NSMutableData *text = [NSMutableData dataWithLength:(*env)->GetArrayLength(env, bytes)];
    (*env)->GetByteArrayRegion(env, bytes, 0, (jsize)text.length, text.mutableBytes);
    NSString *s = [[NSString alloc] initWithData:text encoding:NSUTF8StringEncoding];
    if (!s) return;
    // (as an argument of one short script: written into a script of its own, the page would compile and keep each one)
    dispatch_async(dispatch_get_main_queue(), ^{
      [web callAsyncJavaScript:@"__engine.message(m)" arguments:@{ @"m": s } inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
    });
  }
}

// ---- the page ----

/*
 * Where in a picture its subject is: a grey picture of the same size (PNG), white on whoever or whatever stands in front.
 * Nothing on iOS 16, or when it finds none.
 */
static NSData *subjectOf(NSData *picture) {
  if (@available(iOS 17.0, *)) {
    VNGenerateForegroundInstanceMaskRequest *ask = [VNGenerateForegroundInstanceMaskRequest new];
    VNImageRequestHandler *in = [[VNImageRequestHandler alloc] initWithData:picture options:@{}];
    if (![in performRequests:@[ ask ] error:nil] || !ask.results.count) return nil;
    VNInstanceMaskObservation *found = ask.results.firstObject;
    CVPixelBufferRef mask = [found generateScaledMaskForImageForInstances:found.allInstances fromRequestHandler:in error:nil];
    if (!mask) return nil;
    CVPixelBufferLockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
    size_t w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask), row = CVPixelBufferGetBytesPerRow(mask);
    const char *from = CVPixelBufferGetBaseAddress(mask);
    NSMutableData *grey = [NSMutableData dataWithLength:w * h];
    unsigned char *to = grey.mutableBytes;
    BOOL known = CVPixelBufferGetPixelFormatType(mask) == kCVPixelFormatType_OneComponent32Float;
    if (known) for (size_t y = 0; y < h; y++) {
      const float *line = (const float *)(from + y * row);
      for (size_t x = 0; x < w; x++) to[y * w + x] = (unsigned char)(fminf(1, fmaxf(0, line[x])) * 255);
    }
    CVPixelBufferUnlockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
    CVPixelBufferRelease(mask);
    if (!known) return nil;
    CGColorSpaceRef space = CGColorSpaceCreateDeviceGray();
    CGContextRef c = CGBitmapContextCreate(to, w, h, 8, w, space, (CGBitmapInfo)kCGImageAlphaNone);
    CGImageRef image = CGBitmapContextCreateImage(c);
    NSData *png = UIImagePNGRepresentation([UIImage imageWithCGImage:image]);
    CGImageRelease(image);
    CGContextRelease(c);
    CGColorSpaceRelease(space);
    return png;
  }
  return nil;
}

/* The page asks for a picture's subject (both ways in base64). */
@interface Cutter : NSObject <WKScriptMessageHandlerWithReply>
@end
@implementation Cutter
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m replyHandler:(void (^)(id, NSString *))reply {
  static dispatch_queue_t line;
  if (!line) line = dispatch_queue_create("cutter", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INITIATED, 0));
  NSData *picture = [m.body isKindOfClass:NSString.class] ? [[NSData alloc] initWithBase64EncodedString:m.body options:0] : nil;
  dispatch_async(line, ^{
    @autoreleasepool {
      NSString *cut = picture ? [subjectOf(picture) base64EncodedStringWithOptions:0] : nil;
      dispatch_async(dispatch_get_main_queue(), ^{ reply(cut ?: NSNull.null, nil); });
    }
  });
}
@end

@interface Page : NSObject <WKURLSchemeHandler, WKScriptMessageHandler, WKNavigationDelegate>
@end

@implementation Page
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
  static NSDictionary *types;
  if (!types) types = @{ @"html": @"text/html", @"js": @"text/javascript", @"mjs": @"text/javascript", @"css": @"text/css", @"json": @"application/json",
    @"webp": @"image/webp", @"png": @"image/png", @"jpg": @"image/jpeg", @"svg": @"image/svg+xml", @"woff2": @"font/woff2", @"woff": @"font/woff", @"ttf": @"font/ttf",
    @"mp3": @"audio/mpeg", @"m4a": @"audio/mp4", @"ogg": @"audio/ogg", @"wav": @"audio/wav", @"wasm": @"application/wasm", @"glb": @"model/gltf-binary" };
  NSURL *url = task.request.URL;
  NSString *path = url.path.length > 1 ? url.path : @"/index.html";
  NSData *data = [path containsString:@".."] ? nil
    : [NSData dataWithContentsOfFile:[[NSBundle.mainBundle.bundlePath stringByAppendingPathComponent:@"www"] stringByAppendingPathComponent:path] options:NSDataReadingMappedIfSafe error:nil];
  NSMutableDictionary *head = [NSMutableDictionary dictionary];
  NSInteger code = data ? 200 : 404;
  if (data) {
    head[@"Content-Type"] = types[path.pathExtension] ?: @"application/octet-stream";
    head[@"Accept-Ranges"] = @"bytes";
    // music is read in pieces
    unsigned long long from = 0, to = 0;
    NSString *range = [task.request valueForHTTPHeaderField:@"Range"];
    int ends = range ? sscanf(range.UTF8String, "bytes=%llu-%llu", &from, &to) : 0;
    if (ends > 0 && from < data.length) {
      if (ends < 2 || to >= data.length) to = data.length - 1;
      if (from <= to) {
        head[@"Content-Range"] = [NSString stringWithFormat:@"bytes %llu-%llu/%lu", from, to, (unsigned long)data.length];
        data = [data subdataWithRange:NSMakeRange(from, to - from + 1)];
        code = 206;
      }
    }
  }
  head[@"Content-Length"] = [NSString stringWithFormat:@"%lu", (unsigned long)data.length];
  [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url statusCode:code HTTPVersion:@"HTTP/1.1" headerFields:head]];
  if (data.length) [task didReceiveData:data];
  [task didFinish];
}
- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {
}
- (void)userContentController:(WKUserContentController *)c didReceiveScriptMessage:(WKScriptMessage *)m {
  if ([m.body isKindOfClass:NSString.class]) tellEngine(m.body);
}
- (void)load {
  // --quiet, or anything run by itself (--run=, a test): no sound
  BOOL quiet = argument(@"--quiet") != nil || argument(@"--run=") != nil;
  [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:quiet ? @"clownfish://app/?quiet" : @"clownfish://app/"]]];
}
/* iOS may end the page's process to save memory: it's loaded again, and picks the game up where it was. */
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
  tellEngine(@"log the page's process ended; loading it again");
  tellEngine(@"gone");
  [self load];
}
@end

// ---- the app ----

@interface Screen : UIViewController
@end
@implementation Screen
- (UIStatusBarStyle)preferredStatusBarStyle { return UIStatusBarStyleLightContent; }
/* a card lifted out of the hand starts near the bottom edge: the first swipe there is the game's */
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures { return UIRectEdgeBottom; }
@end

@interface ClownfishScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end
@implementation ClownfishScene
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  static Page *page;
  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  Screen *screen = [Screen new];
  screen.view.backgroundColor = UIColor.blackColor;
  BOOL fresh = !web;
  if (fresh) {
    page = [Page new];
    WKWebViewConfiguration *c = [WKWebViewConfiguration new];
    [c setURLSchemeHandler:page forURLScheme:@"clownfish"];
    [c.userContentController addScriptMessageHandler:page name:@"engine"];
    [c.userContentController addScriptMessageHandlerWithReply:[Cutter new] contentWorld:WKContentWorld.pageWorld name:@"cutout"];
    c.allowsInlineMediaPlayback = YES;
    c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    web = [[WKWebView alloc] initWithFrame:screen.view.bounds configuration:c];
    web.navigationDelegate = page;
    web.allowsLinkPreview = NO;
    if (@available(iOS 16.4, *)) web.inspectable = YES;
    web.backgroundColor = web.scrollView.backgroundColor = web.underPageBackgroundColor = UIColor.blackColor;
    // the page fills the screen and lays itself out round the cutout; nothing of iOS's goes over its edges
    web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    web.scrollView.scrollEnabled = NO;
    web.scrollView.bounces = NO;
    if (@available(iOS 26.0, *)) web.scrollView.topEdgeEffect.hidden = web.scrollView.bottomEdgeEffect.hidden = YES;
  }
  web.frame = screen.view.bounds;
  web.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  [screen.view addSubview:web];
  self.window.rootViewController = screen;
  [self.window makeKeyAndVisible];
  // (once it's on the screen, so that the page knows from the start what the cutout takes)
  if (fresh) dispatch_async(dispatch_get_main_queue(), ^{ [page load]; });
  // a bot's turn can outlast the screen's timeout
  UIApplication.sharedApplication.idleTimerDisabled = YES;
}
@end

@interface Clownfish : UIResponder <UIApplicationDelegate>
@end
@implementation Clownfish
@end

static int count;
static char **words;
static void *java(void *unused) {
  pthread_setname_np("java main");
  main(count, words);
  return NULL;
}

__attribute__((used, visibility("default"))) int clownfish_entry(int argc, char **argv) {
  @autoreleasepool {
    count = argc;
    words = argv;
    said = [NSMutableArray array];
    heard = [NSCondition new];
    // room for the engine from the start: the collector then runs a tenth as often, and the cards load in half the time
    size_t room = MIN((size_t)800 << 20, os_proc_available_memory() / 4);
    if (room > (size_t)200 << 20) setenv("GC_INITIAL_HEAP_SIZE", [NSString stringWithFormat:@"%zu", room].UTF8String, 1);
    collector_prepare();
    pthread_t t;
    pthread_attr_t a;
    pthread_attr_init(&a);
    pthread_attr_setstacksize(&a, 16 << 20);
    pthread_create(&t, &a, java, NULL);
  }
  @autoreleasepool {
    return UIApplicationMain(argc, argv, nil, @"Clownfish");
  }
}
