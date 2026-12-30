/** Вершина: персона — коло, команда — квадрат, тож їх видно й без кольору */
export const PersonShape = ({ kind, r }: { kind: 'person' | 'team'; r: number }) =>
  kind === 'team' ? <rect className="pnode-shape" x={-r} y={-r} width={2 * r} height={2 * r} rx={r / 3} /> : <circle className="pnode-shape" r={r} />;
