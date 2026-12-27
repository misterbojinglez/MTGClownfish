/*
 * Java's memory collector stops every thread of the program while it works, a tenth of a second or so each time on a
 * phone. In this app that would stop the screen too: iOS shows each of the web page's frames from the main thread. Only
 * the threads Java itself uses need to stop, so the collector is given a list of those alone.
 *
 * It asks the system for the list with task_threads. This definition is what the app's own code gets when it is linked
 * (the system's libraries go on using the system's). The threads the collector knows are in its table, GC_threads
 * (Boehm GC 7, as in RoboVM 2.3.24). Java never runs on any other thread here: the page's messages cross in Shell.m.
 */
#include <dlfcn.h>
#include <mach/mach.h>
#include <stdint.h>

struct collector_thread {
  struct collector_thread *next;
  void *id;
  mach_port_t port;
};
extern struct collector_thread *volatile GC_threads[256];

typedef kern_return_t (*list_fn)(task_inspect_t, thread_act_array_t *, mach_msg_type_number_t *);
static list_fn system_list;

/* Before Java starts (dlsym takes a lock, which a thread already stopped could be holding). */
void collector_prepare(void) { system_list = (list_fn)dlsym(RTLD_NEXT, "task_threads"); }

static int java_thread(mach_port_t port) {
  for (int i = 0; i < 256; i++)
    for (struct collector_thread *t = GC_threads[i]; t; t = t->next)
      if (t->port == port) return 1;
  return 0;
}

kern_return_t task_threads(task_inspect_t task, thread_act_array_t *list, mach_msg_type_number_t *count) {
  kern_return_t r = system_list(task, list, count);
  if (r != KERN_SUCCESS) return r;
  mach_msg_type_number_t kept = 0;
  for (mach_msg_type_number_t i = 0; i < *count; i++) {
    if (java_thread((*list)[i])) (*list)[kept++] = (*list)[i];
    else mach_port_deallocate(mach_task_self(), (*list)[i]);
  }
  *count = kept;
  return r;
}
