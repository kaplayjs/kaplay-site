let lightbox: HTMLElement;
let lightboxWrapper: HTMLImageElement;
let lightboxImg: HTMLImageElement;
let activeImg: HTMLImageElement | null = null;
let isBusy = false;

const selector = ".prose p > img:not(.no-lightbox), [data-lightbox]";

const timing: KeyframeAnimationOptions = {
    duration: 300,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
    fill: "forwards",
};

export const initLightboxAstro = () => {
    document.addEventListener("astro:page-load", initLightbox);
};

export const initLightbox = () => {
    initDom();
    document.querySelectorAll<HTMLImageElement>(selector).forEach(img => {
        const isZoomable = () =>
            shouldOpen(img) && img.classList.add("lightbox-img");
        if (img.complete) isZoomable();
        else img.addEventListener("load", isZoomable, { once: true });
        img.addEventListener("click", () => openLightbox(img));
    });
};

export const openLightbox = async (img: HTMLImageElement) => {
    if (isBusy) return;

    if (!lightbox) initDom();

    if (!img.complete) {
        try {
            await img.decode();
        } catch {
            return;
        }
    }

    if (!shouldOpen(img)) return;

    activeImg = img;

    lightboxImg.src = img.src;
    lightboxImg.alt = img.alt;
    lightboxWrapper.style.aspectRatio =
        `${img.naturalWidth} / ${img.naturalHeight}`;

    await lightboxImg.decode();
    lightbox.classList.add("active");

    animate(img, false).then(() => {
        document.addEventListener("scroll", closeLightbox, { passive: true });
        document.addEventListener("keydown", closeOnEsc);
    });
};

export const closeLightbox = () => {
    if (isBusy || !activeImg) return;

    document.removeEventListener("scroll", closeLightbox);
    document.removeEventListener("keydown", closeOnEsc);

    const to = lightboxImg.getBoundingClientRect();
    const startScrollX = window.scrollX;
    const startScrollY = window.scrollY;

    const syncScroll = () => {
        const scrolledX = window.scrollX - startScrollX;
        const scrolledY = window.scrollY - startScrollY;
        lightboxWrapper.style.left = `${to.left - scrolledX}px`;
        lightboxWrapper.style.top = `${to.top - scrolledY}px`;
    };
    window.addEventListener("scroll", syncScroll, { passive: true });

    lightbox.classList.add("closing");

    animate(activeImg, true).then(() => {
        window.removeEventListener("scroll", syncScroll);
        lightbox.classList.remove("active", "closing");
        activeImg = null;
    });
};

async function animate(img: HTMLImageElement, isClosing: boolean) {
    isBusy = true;

    const from = img.getBoundingClientRect();
    const to = lightboxImg.getBoundingClientRect();

    const sx = from.width / to.width;
    const sy = from.height / to.height;
    const startZoom = Math.max(sx, sy);

    Object.assign(lightboxWrapper.style, {
        position: "fixed",
        left: `${to.left}px`,
        top: `${to.top}px`,
        width: `${to.width}px`,
        height: `${to.height}px`,
        transformOrigin: "0 0",
        overflow: "hidden",
    });

    Object.assign(lightboxImg.style, {
        transformOrigin: "center",
        width: "100%",
        height: "100%",
    });

    const parseAxisOffset = (raw = "50%") => {
        const expr = raw.startsWith("clamp(")
            ? (raw.split(",")[1] ?? raw)
            : raw;
        const pct = expr.match(/([+-]?\s*[\d.]+)%/);
        const px = expr.match(/([+-]?\s*[\d.]+)px/);
        return [
            pct ? parseFloat(pct[1].replace(/\s+/g, "")) / 100 : 0.5,
            px ? parseFloat(px[1].replace(/\s+/g, "")) : 0,
        ];
    };

    const clampOffset = (overflow: number, focal: number, abs: number) => {
        const min = Math.min(0, overflow);
        const max = Math.max(0, overflow);
        return Math.max(min, Math.min(max, overflow * focal + abs))
            - overflow * focal;
    };

    const [rawX, rawY] = getComputedStyle(img).objectPosition
        .split(/\s+(?![^(]*\))/);
    const [focalX, absX] = parseAxisOffset(rawX);
    const [focalY, absY] = parseAxisOffset(rawY);

    const coverScale = Math.max(
        from.width / img.naturalWidth,
        from.height / img.naturalHeight,
    );
    const fromW = img.naturalWidth * coverScale;
    const fromH = img.naturalHeight * coverScale;
    const baseOffsetX = (to.width - fromW) * focalX - to.width / 2;
    const baseOffsetY = (to.height - fromH) * focalY - to.height / 2;
    const shiftX = clampOffset(from.width - fromW, focalX, absX);
    const shiftY = clampOffset(from.height - fromH, focalY, absY);

    const steps = 15;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const parentFrames: Keyframe[] = [];
    const childFrames: Keyframe[] = [];

    for (let i = 0; i <= steps; i++) {
        const t = isClosing ? 1 - i / steps : i / steps;
        const x = lerp(sx, 1, t);
        const y = lerp(sy, 1, t);
        const zoom = lerp(startZoom, 1, t);

        const cScaleX = zoom / x;
        const cScaleY = zoom / y;
        const offsetX =
            ((x * to.width - zoom * fromW) * focalX + shiftX * (1 - t)) / x
            - to.width / 2 - cScaleX * baseOffsetX;
        const offsetY =
            ((y * to.height - zoom * fromH) * focalY + shiftY * (1 - t)) / y
            - to.height / 2 - cScaleY * baseOffsetY;

        parentFrames.push({
            transform: `translate3d(${(from.left - to.left) * (1 - t)}px, ${
                (from.top - to.top) * (1 - t)
            }px, 0) scale(${x}, ${y})`,
        });
        childFrames.push({
            transform:
                `translate3d(${offsetX}px, ${offsetY}px, 0) scale(${cScaleX}, ${cScaleY})`,
        });
    }

    const parentAnim = lightboxWrapper.animate(parentFrames, timing);
    const childAnim = lightboxImg.animate(childFrames, timing);

    await Promise.all([parentAnim.finished, childAnim.finished]);
    parentAnim.cancel();
    childAnim.cancel();
    lightboxWrapper.style.cssText =
        `aspect-ratio: ${lightboxWrapper.style.aspectRatio}`;
    lightboxImg.removeAttribute("style");
    isBusy = false;
}

function initDom() {
    lightbox = document.querySelector("#lightbox")!;
    lightboxWrapper = document.querySelector("#lightbox-wrapper")!;
    lightboxImg = document.querySelector("#lightbox-img")!;
    lightbox?.addEventListener("click", closeLightbox);
}

function shouldOpen(img: HTMLImageElement) {
    const { clientWidth: w, clientHeight: h } = img;
    const { naturalWidth: nw, naturalHeight: nh } = img;
    if (!w || !h || !nw || !nh) return false;

    const coverScale = Math.max(w / nw, h / nh);
    const isCropped = nw * coverScale - w > 20 || nh * coverScale - h > 20;

    if (isCropped) return true;

    const maxW = Math.min(nw, innerWidth * 0.95);
    const maxH = Math.min(nh, innerHeight * 0.95);
    const lightboxScale = Math.min(maxW / nw, maxH / nh);
    const targetW = nw * lightboxScale;
    const targetH = nh * lightboxScale;
    const growsEnough = targetW > w + 80 || targetH > h + 80;

    return growsEnough;
}

function closeOnEsc(e: KeyboardEvent) {
    if (!isBusy && e.key === "Escape") closeLightbox();
}
