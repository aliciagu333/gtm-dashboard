/**
 * The product mark and name from the approved design (style-preview-v11.html, D242): a 3x3
 * grid of squares, alternate ones blue, beside the word "Outbound". Decorative mark only.
 */
export function Brand() {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      Outbound
    </span>
  );
}
