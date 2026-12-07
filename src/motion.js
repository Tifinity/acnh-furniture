const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function popBubbleSurface(element) {
  if (reducedMotion.matches || !element?.animate) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === "catalogue-bubble-pop") animation.cancel();
  }
  const motion = element.animate([
    { opacity: .76, translate: "0 6px", scale: .94 },
    { opacity: 1, translate: "0 -2px", scale: 1.03, offset: .62 },
    { opacity: 1, translate: "0 0", scale: 1 },
  ], { duration: 310, easing: "cubic-bezier(.22, .85, .36, 1.18)" });
  motion.id = "catalogue-bubble-pop";
}

function releaseBubbles(anchor) {
  if (reducedMotion.matches || !anchor?.isConnected) return;
  anchor.querySelector(":scope > .bubble-burst")?.remove();
  const burst = document.createElement("span");
  burst.className = "bubble-burst";
  burst.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 6; index += 1) {
    const bubble = document.createElement("i");
    burst.append(bubble);
  }
  anchor.append(burst);
  setTimeout(() => burst.remove(), 650);
}

reducedMotion.addEventListener("change", event => {
  if (!event.matches) return;
  for (const burst of document.querySelectorAll(".bubble-burst")) burst.remove();
  for (const animation of document.getAnimations()) {
    if (animation.id === "catalogue-bubble-pop") animation.cancel();
  }
});
