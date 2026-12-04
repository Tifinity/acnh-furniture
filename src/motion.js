const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function popBubbleSurface(element) {
  if (reducedMotion.matches || !element?.animate) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === "catalogue-bubble-pop") animation.cancel();
  }
  const motion = element.animate([
    { opacity: .72, translate: "0 5px", scale: .975 },
    { opacity: 1, translate: "0 -1px", scale: 1.012, offset: .66 },
    { opacity: 1, translate: "0 0", scale: 1 },
  ], { duration: 280, easing: "cubic-bezier(.2, .7, .32, 1)" });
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
