import { useEffect, useState } from 'react';
import { getCachedBlobUrl } from '../../services/api.js';

const PLACEHOLDER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// Loads a protected image with the login token so it shows even when
// the browser blocks cross-site cookies on plain <img> requests.
export function useAuthBlobUrl(src, version = '') {
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!src) {
      setUrl('');
      return undefined;
    }
    if (/^(blob:|data:)/i.test(src)) {
      setUrl(src);
      return undefined;
    }
    let cancelled = false;
    setUrl('');
    getCachedBlobUrl(src, version)
      .then((blobUrl) => {
        if (!cancelled) setUrl(blobUrl);
      })
      .catch(() => {
        if (!cancelled) setUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [src, version]);

  return url;
}

export function AuthImage({ src, version = '', alt = '', placeholder = PLACEHOLDER, ...rest }) {
  const url = useAuthBlobUrl(src, version);
  return <img src={url || placeholder} alt={alt} {...rest} />;
}
