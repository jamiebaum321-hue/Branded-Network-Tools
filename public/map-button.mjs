// "Open map" button: jumps straight to a client's Introduction map tab.
// Used on Overview rows, Pipelines cards and Client Portal cards. Styles live in map-button.css.
import { h, icon, pathId } from './ui.mjs';

export const mapButton = (clientId, name) =>
  `<a class="map-button" href="/clients/${pathId(clientId)}?tab=map" draggable="false" aria-label="Open ${h(name)} introduction map" title="Open introduction map">${icon('network')}<span>Open map</span></a>`;
