/** Cookies GA (`_ga`, `_ga_<stream>`) and the Meta Pixel (`_fbp`, `_fbc`) set on our domain. */
const TRACKING_COOKIE = /^(?:_ga(?:_.+)?|_fbp|_fbc)$/;

/**
 * Deletes them once consent is withdrawn: the tools stop sending, but leave
 * their cookies behind. They set them on the widest domain they can
 * (`.bitcoindeepa.com`), and a cookie only goes away when the domain matches,
 * so each parent domain is tried. The website shares that domain: its GA and
 * Pixel ids are reset too.
 */
export function deleteTrackingCookies(): void {
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((name) => TRACKING_COOKIE.test(name));
  if (!names.length) return;

  const labels = window.location.hostname.split(".");
  // app.bitcoindeepa.com → app.bitcoindeepa.com, bitcoindeepa.com
  const domains = labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
  for (const name of names) {
    const expired = `${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    document.cookie = expired;
    for (const domain of domains) document.cookie = `${expired}; Domain=${domain}`;
  }
}
