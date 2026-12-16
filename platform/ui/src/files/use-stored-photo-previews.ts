import { useCallback, useEffect, useRef, useState } from 'react';

export function useStoredPhotoPreviews() {
  const [storedPreviewUrls, setStoredPreviewUrls] = useState<readonly (string | undefined)[]>([]);
  const storedPreviewUrlsRef = useRef(storedPreviewUrls);
  storedPreviewUrlsRef.current = storedPreviewUrls;

  const revokePreview = useCallback((url: string) => {
    URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    return () => {
      for (const url of storedPreviewUrlsRef.current) {
        if (url) {
          revokePreview(url);
        }
      }
    };
  }, [revokePreview]);

  // Slots follow the stored list by index. A photo already in the list has an empty slot;
  // revoking happens only for the index the screen removes.
  const rememberPreview = useCallback((previewUrl: string, index: number) => {
    setStoredPreviewUrls((urls) => {
      const next = urls.slice();
      while (next.length <= index) {
        next.push(undefined);
      }
      next[index] = previewUrl;
      storedPreviewUrlsRef.current = next;
      return next;
    });
  }, []);

  const forgetPreviewAt = useCallback(
    (index: number) => {
      setStoredPreviewUrls((urls) => {
        const url = urls[index];
        if (url) {
          revokePreview(url);
        }
        const next = urls.filter((_, position) => position !== index);
        storedPreviewUrlsRef.current = next;
        return next;
      });
    },
    [revokePreview],
  );

  return { storedPreviewUrls, rememberPreview, forgetPreviewAt, revokePreview };
}
