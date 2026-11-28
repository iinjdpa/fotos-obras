/**
 * Puentes que las vistas usan para hablar con la pantalla principal.
 * `app.js` los rellena al arrancar; así `views.js` no depende de `app.js`.
 */
export const hooks = {
  renderHome() {},
  refreshVisit() {},
  goHome() {},
  openVisitById() {},
  setTitle() {},
  pauseCamera() {},
  resumeCamera() {},
  freshGps() {
    return null;
  },
  onSettingsChanged() {},
};
