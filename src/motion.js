const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function popBubbleSurface(element) {
  if (reducedMotion.matches || !element?.animate) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === "catalogue-bubble-pop") animation.cancel();
  }
  const motion = element.animate([
    { opacity: .76, translate: "0 6px", scale: .94 },
    { opacity: 1, translate: "0 -2px", scale: 1.028, offset: .62 },
    { opacity: 1, translate: "0 0", scale: 1 },
  ], { duration: 300, easing: "cubic-bezier(.22, .85, .36, 1.18)" });
  motion.id = "catalogue-bubble-pop";
}

reducedMotion.addEventListener("change", event => {
  if (!event.matches) return;
  for (const animation of document.getAnimations()) {
    if (animation.id === "catalogue-bubble-pop") animation.cancel();
  }
});
