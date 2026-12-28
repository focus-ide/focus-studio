/** What costs least comes first; of what costs the same, what was there first. push(cost, item), pop(): { cost, item }, or undefined when it is empty. */
export function queue() {
  const heap = [], less = (a, b) => a.cost < b.cost || (a.cost === b.cost && a.turn < b.turn);
  let turn = 0;
  return {
    push(cost, item) {
      const e = { cost, item, turn: turn++ };
      let i = heap.push(e) - 1;
      while (i > 0) { const up = (i - 1) >> 1; if (!less(e, heap[up])) break; heap[i] = heap[up]; i = up; }
      heap[i] = e;
    },
    pop() {
      const top = heap[0], e = heap.pop();
      if (!heap.length) return top;
      let i = 0;
      for (;;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && less(heap[k + 1], heap[k])) k++; if (!less(heap[k], e)) break; heap[i] = heap[k]; i = k; }
      heap[i] = e;
      return top;
    },
  };
}
