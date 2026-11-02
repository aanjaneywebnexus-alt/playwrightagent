// Whole-site load: anonymous visitors + logged-in API users at the same time,
// plus a few real browsers when LOAD_INCLUDE_BROWSER=true. This is the closest to real
// traffic. LOAD_MIX_VISITORS (default 0.3) is the share of VUs that are visitors.
import { stagesFor, MAX_VUS } from './lib/config.js';
import { setup as frontendSetup, visitors, options as frontendOptions } from './frontend.js';
import { setup as apiSetup, apiUsers, options as apiOptions } from './api.js';
import { options as browserOptions, uiUsers } from './browser.js';

const VISITOR_SHARE = Math.min(0.9, Math.max(0.1, Number(__ENV.LOAD_MIX_VISITORS || 0.3)));
const scale = share =>
  stagesFor().map(s => ({ ...s, target: Math.max(s.target ? 1 : 0, Math.round(s.target * share)) }));

const scenarios = {
  visitors: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: scale(VISITOR_SHARE),
    gracefulRampDown: '30s',
    exec: 'visitors'
  },
  api_users: {
    executor: 'ramping-vus',
    startVUs: 0,
    stages: scale(1 - VISITOR_SHARE),
    gracefulRampDown: '30s',
    exec: 'apiUsers'
  }
};
if (__ENV.LOAD_INCLUDE_BROWSER === 'true') scenarios.ui = browserOptions.scenarios.ui;

export const options = {
  scenarios,
  thresholds: {
    ...frontendOptions.thresholds,
    ...apiOptions.thresholds,
    ...(__ENV.LOAD_INCLUDE_BROWSER === 'true' ? browserOptions.thresholds : {})
  },
  setupTimeout: '2m'
};

export function setup() {
  return { ...frontendSetup(), ...apiSetup(), maxVus: MAX_VUS };
}

export { visitors, apiUsers, uiUsers };
