import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * File Saver Utility for Web, Android WebView / Capacitor Apps & Desktop
 * Provides fail-proof file saving, sharing, and downloading across all platforms.
 */

export const saveOrDownloadFile = async (filename: string, content: string, mimeType: string = 'text/plain') => {
  const blob = new Blob([content], { type: mimeType });
  await saveOrDownloadBlob(filename, blob);
};

export const saveOrDownloadBlob = async (filename: string, blob: Blob) => {
  try {
    if (Capacitor.isNativePlatform()) {
      // Native Capacitor handling
      const base64Data = await blobToBase64(blob);
      const base64String = base64Data.split(',')[1];
      
      try {
        // Try to get permission and save directly to Documents
        const permStatus = await Filesystem.requestPermissions();
        if (permStatus.publicStorage === 'granted' || permStatus.publicStorage === 'prompt') {
            const result = await Filesystem.writeFile({
              path: filename,
              data: base64String,
              directory: Directory.Documents
            });
            alert(`File saved successfully to Documents folder: ${filename}`);
            return;
        } else {
            throw new Error('Permission denied');
        }
      } catch (err) {
        // Fallback to cache and share if permission denied or error
        console.log('Direct save failed, falling back to share intent', err);
        const result = await Filesystem.writeFile({
          path: filename,
          data: base64String,
          directory: Directory.Cache
        });
        
        try {
          await Share.share({
            title: filename,
            url: result.uri,
            dialogTitle: 'Save or Share File'
          });
        } catch (shareErr) {
          console.log('Share cancelled or failed', shareErr);
          alert(`File saved to cache. Please share it to save permanently.`);
        }
      }
      return;
    }

    // 1. Android Native Bridge Share (Legacy Fallback)
    const bridge = (window as any).AndroidBridge;
    if (bridge && typeof bridge.shareText === 'function') {
      const textContent = await blob.text();
      bridge.shareText(`Save ${filename}`, textContent);
      return;
    }

    // 2. Navigator Share API (Mobile / Touch Devices only so desktop downloads directly)
    const isMobileBrowser = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isMobileBrowser && navigator.share) {
      try {
        const file = new File([blob], filename, { type: blob.type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: filename,
            text: `AM - ${filename}`
          });
          return;
        }
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        console.log('Navigator file share skipped, falling back to download');
      }
    }

    // 3. Blob URL Download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      if (document.body.contains(a)) {
        document.body.removeChild(a);
      }
      URL.revokeObjectURL(url);
    }, 5000);

  } catch (err) {
    console.error('File saving failed:', err);
    throw err;
  }
};

const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.readAsDataURL(blob);
  });
};

