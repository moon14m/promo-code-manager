
const FLOCI_API = 'http://7308bca655.execute-api.localhost.floci.io:4566';

const VERCEL_API = 'https://promo-code-manager-rouge.vercel.app';

const { hostname, port } = window.location;
let API_ROOT;
if (port === '4566') {
  API_ROOT = FLOCI_API;
} else if (['localhost', '127.0.0.1'].includes(hostname)) {
  API_ROOT = 'http://localhost:3000';
} else {
  API_ROOT = VERCEL_API;
}
