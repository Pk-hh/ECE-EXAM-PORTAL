/**
 * Shared Image & Google Drive URL Utilities
 * Converts Google Drive sharing/viewer links into direct embeddable image URLs
 * and loads images with automatic fallback across Google image endpoints.
 */
(function(global) {
    "use strict";

    let loadTokenCounter = 0;

    function prepareRawUrl(rawUrl) {
        let url = String(rawUrl || "").trim();
        if (!url) return "";
        if (!/^https?:\/\//i.test(url) && !/^data:/i.test(url) && !/^blob:/i.test(url)) {
            if (/^(drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|lh\d*\.googleusercontent\.com)\//i.test(url)) {
                url = "https://" + url;
            }
        }
        return url;
    }

    /**
     * Extract Google Drive file ID from common sharing, viewer, thumbnail, or CDN URLs.
     * Returns null for non-Google-Drive URLs.
     */
    function extractGoogleDriveFileId(rawUrl) {
        const url = prepareRawUrl(rawUrl);
        if (!url) return null;

        try {
            const parsed = new URL(url);
            const host = parsed.hostname.toLowerCase();

            if (
                host === "drive.google.com" ||
                host === "docs.google.com" ||
                host === "drive.usercontent.google.com" ||
                host.endsWith(".googleusercontent.com")
            ) {
                const filePathMatch = parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/);
                if (filePathMatch) return filePathMatch[1];

                if (host.endsWith(".googleusercontent.com")) {
                    const lhMatch = parsed.pathname.match(/\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})/);
                    if (lhMatch) return lhMatch[1];
                }

                if (
                    host === "drive.google.com" ||
                    host === "drive.usercontent.google.com" ||
                    (host === "docs.google.com" && parsed.pathname.startsWith("/uc"))
                ) {
                    const idParam = parsed.searchParams.get("id");
                    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
                }
            }
        } catch (e) {
            const fallbackMatch = url.match(
                /(?:drive\.google\.com\/(?:file\/(?:u\/\d+\/)?d\/|open\?.*?id=|uc\?.*?id=|thumbnail\?.*?id=)|docs\.google\.com\/uc\?.*?id=|drive\.usercontent\.google\.com\/download\?.*?id=|lh\d*\.googleusercontent\.com\/(?:u\/\d+\/)?d\/)([a-zA-Z0-9_-]{10,})/i
            );
            if (fallbackMatch) return fallbackMatch[1];
        }

        return null;
    }

    function isGoogleDriveUrl(rawUrl) {
        return extractGoogleDriveFileId(rawUrl) !== null;
    }

    /**
     * Convert Google Drive links to a direct embeddable image URL.
     * Non-Drive URLs are returned trimmed as-is.
     */
    function normalizeImageUrl(rawUrl) {
        const url = prepareRawUrl(rawUrl);
        if (!url) return "";
        const fileId = extractGoogleDriveFileId(url);
        if (fileId) {
            return `https://lh3.googleusercontent.com/d/${fileId}=s1600`;
        }
        return url;
    }

    /**
     * Return ordered candidate URLs to try for an image element.
     * Google Drive files get multiple direct CDN/thumbnail/download endpoints.
     */
    function getImageCandidates(rawUrl) {
        const url = prepareRawUrl(rawUrl);
        if (!url) return [];
        const fileId = extractGoogleDriveFileId(url);
        if (!fileId) return [url];

        const candidates = [
            `https://lh3.googleusercontent.com/d/${fileId}=s1600`,
            `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`,
            `https://lh3.googleusercontent.com/d/${fileId}`,
            `https://drive.usercontent.google.com/download?id=${fileId}&export=view`,
            `https://drive.google.com/uc?export=view&id=${fileId}`
        ];

        return [...new Set(candidates)];
    }

    /**
     * Rewrite <img src="..."> attributes inside HTML strings (e.g. question/option markup)
     * without parsing the surrounding LaTeX text as HTML.
     */
    function normalizeHtmlImageUrls(html) {
        const str = String(html || "");
        if (!str || !/<img\b/i.test(str)) return str;

        return str.replace(/<img\b([^>]*?)>/gi, (fullTag, attrs) => {
            const updatedAttrs = attrs.replace(
                /(\bsrc\s*=\s*)(["'])([^"']+)\2/i,
                (m, prefix, quote, srcVal) => `${prefix}${quote}${normalizeImageUrl(srcVal)}${quote}`
            );
            return `<img${updatedAttrs}>`;
        });
    }

    /**
     * Load an <img> element with referrerPolicy="no-referrer" and automatic fallback
     * across candidate URLs. Guards against stale callbacks when src changes rapidly.
     */
    function loadImageWithFallback(imgEl, rawUrl, options) {
        if (!imgEl) return;
        const opts = options || {};
        const candidates = getImageCandidates(rawUrl);
        const isDrive = isGoogleDriveUrl(rawUrl);

        loadTokenCounter += 1;
        const token = String(loadTokenCounter);
        imgEl.dataset.imgLoadToken = token;
        imgEl.referrerPolicy = "no-referrer";

        if (candidates.length === 0) {
            imgEl.onload = null;
            imgEl.onerror = null;
            imgEl.removeAttribute("src");
            if (typeof opts.onEmpty === "function") opts.onEmpty();
            return;
        }

        let idx = 0;

        const tryNext = () => {
            if (imgEl.dataset.imgLoadToken !== token) return;
            imgEl.src = candidates[idx];
        };

        imgEl.onload = () => {
            if (imgEl.dataset.imgLoadToken !== token) return;
            imgEl.style.display = "";
            if (typeof opts.onSuccess === "function") {
                opts.onSuccess(imgEl.src, isDrive);
            }
        };

        imgEl.onerror = () => {
            if (imgEl.dataset.imgLoadToken !== token) return;
            idx += 1;
            if (idx < candidates.length) {
                tryNext();
            } else {
                imgEl.onload = null;
                imgEl.onerror = null;
                if (typeof opts.onAllFailed === "function") {
                    opts.onAllFailed(rawUrl, isDrive);
                }
            }
        };

        imgEl.style.display = "";
        tryNext();
    }

    function cancelImageLoad(imgEl) {
        if (!imgEl) return;
        loadTokenCounter += 1;
        imgEl.dataset.imgLoadToken = String(loadTokenCounter);
        imgEl.onload = null;
        imgEl.onerror = null;
        imgEl.removeAttribute("src");
    }

    global.ImageUtils = {
        extractGoogleDriveFileId,
        isGoogleDriveUrl,
        normalizeImageUrl,
        getImageCandidates,
        normalizeHtmlImageUrls,
        loadImageWithFallback,
        cancelImageLoad
    };
})(window);
