// Recebe os avisos de pedido, mesmo com o painel fechado.
self.addEventListener('push', (e) => {
  const { titulo, corpo } = e.data.json();
  e.waitUntil(Promise.all([
    self.registration.showNotification(titulo, { body: corpo, icon: '../img/icone.png', lang: 'pt-BR' }),
    janelas().then((l) => l.forEach((j) => j.postMessage('atualizar'))),
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(janelas().then(async ([j]) => {
    if (!j) return self.clients.openWindow('./#pedidos');
    j.postMessage('pedidos');
    return j.focus();
  }));
});
const janelas = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => l.filter((j) => j.url.startsWith(self.registration.scope)));
