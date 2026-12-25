import { render } from 'preact';
import { App } from './ui/app.tsx';
import './ui/styles.css';

render(<App />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* The town works without it. */ }); });
}
