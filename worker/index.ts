// Added to the generated service worker by next-pwa. ADR-0046: shows push
// notifications and opens the app when one is tapped.

/* eslint-disable @typescript-eslint/no-explicit-any */
const sw = self as any;

sw.addEventListener("push", (event: any) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(
    sw.registration.showNotification(data.title ?? "STSA Church Directory", {
      body: data.body,
      icon: "/icons/icon-192.png",
      data: { url: data.url ?? "/" },
    })
  );
});

sw.addEventListener("notificationclick", (event: any) => {
  event.notification.close();
  event.waitUntil(sw.clients.openWindow(event.notification.data?.url ?? "/"));
});

export {};
