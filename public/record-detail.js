/* Record detail polish (see record-detail.css). */
(() => {
    'use strict';
    const modal = document.getElementById('viewRecordModal');
    if (!modal) return;
    const photos = document.getElementById('viewRecordMultiImages');
    const hero = document.getElementById('viewRecordHero');
    const hint = modal.querySelector('.vr-photo-hint');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const hintDefault = hint ? hint.innerHTML : '';

    // A soft, dimmed miniature of the photo, used as the backdrop of its own
    // frame. Scaling a 32px copy back up is what blurs it. Photos from another
    // origin can't be read back from a canvas: those keep the plain frame.
    function backdrop(img) {
        if (img.dataset.backdrop === img.currentSrc) return;
        img.dataset.backdrop = img.currentSrc;
        try {
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = Math.max(8, Math.round(32 * img.naturalHeight / img.naturalWidth));
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'rgba(20, 20, 19, 0.28)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            img.style.backgroundImage = `url(${canvas.toDataURL('image/jpeg', 0.7)})`;
        } catch (error) {
            img.style.backgroundImage = '';
        }
    }

    // Every receipt fills its frame, whatever its shape:
    //  · taller than the frame → fills it from the top and can be scanned on
    //    hover; the scan speed follows how much is hidden;
    //  · about the same shape  → fills it, trimming a sliver;
    //  · shorter or landscape  → shown whole, centred over its own backdrop.
    function fit(img) {
        if (!img.naturalWidth || !img.clientWidth || !img.clientHeight) return;
        const shown = img.clientWidth * img.naturalHeight / img.naturalWidth;
        const tall = shown > img.clientHeight * 1.08;
        const short = shown < img.clientHeight * 0.92;
        img.classList.toggle('is-tall', tall);
        img.classList.toggle('is-short', short);
        img.classList.toggle('is-fit', !tall && !short);
        if (short) backdrop(img);
        if (tall) img.style.setProperty('--scan', `${Math.min(7, Math.max(2.2, (shown - img.clientHeight) / 260)).toFixed(1)}s`);
        if (hint) {
            const anyTall = !!photos.querySelector('.vr-photo.is-tall');
            hint.innerHTML = anyTall
                ? '<span class="material-symbols-outlined" style="font-size: 14px; vertical-align: -2px;">swipe_down</span> Pasa el cursor para recorrerlo · clic para ampliar'
                : hintDefault;
        }
    }
    const refit = () => photos?.querySelectorAll('.vr-photo').forEach(fit);
    photos?.addEventListener('load', event => { if (event.target.tagName === 'IMG') fit(event.target); }, true);
    if (photos) new ResizeObserver(refit).observe(photos);
    // New records reuse the same container: refresh the hint and sizes.
    if (photos) new MutationObserver(() => { if (hint) hint.innerHTML = hintDefault; requestAnimationFrame(refit); })
        .observe(photos, { childList: true });

    // The grid of the header shows through around the pointer (desktop only).
    if (hero && window.matchMedia('(hover: hover)').matches) {
        hero.addEventListener('pointermove', event => {
            if (reduceMotion.matches) return;
            const box = hero.getBoundingClientRect();
            hero.style.setProperty('--vd-mx', `${Math.round(event.clientX - box.left)}px`);
            hero.style.setProperty('--vd-my', `${Math.round(event.clientY - box.top)}px`);
        });
        hero.addEventListener('pointerleave', () => {
            hero.style.removeProperty('--vd-mx');
            hero.style.removeProperty('--vd-my');
        });
    }
})();
