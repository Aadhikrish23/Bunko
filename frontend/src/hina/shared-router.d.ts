// In the Hina build, the router Hina's shell shares with plugins (see vite.hina.config.ts).
declare module 'hina-shared-router' {
  export * from 'react-router-dom';
}
