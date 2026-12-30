<script lang="ts" module>
  // Stroke icons, 24×24. Add new ones here so every view uses the same set.
  const PATHS = {
    logo: 'M13 2 4 14h7l-1 8 9-12h-7z',
    draw: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
    cut: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 8h4v4H8zM14 13l3 3M14 16l3-3',
    machine: 'M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 2v4M12 18v4M2 12h4M18 12h4',
    library: 'M3 7h6l2 2h10v10H3z',
    /** Einstellungen: a gear, a ring with eight short teeth. */
    settings: 'M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1',
    link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
    send: 'M5 12h14M13 6l6 6-6 6',
    list: 'M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01',
    close: 'M6 6l12 12M18 6 6 18',
    search: 'M4 11a7 7 0 1 0 14 0 7 7 0 1 0-14 0M16.5 16.5 21 21',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
    minus: 'M5 12h14',
    plus: 'M12 5v14M5 12h14',
    undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
    redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
    /** Opens and closes a step or row (Design-Konzept 12.7). */
    'chevron-down': 'M6 9l6 6 6-6',
    'chevron-up': 'M6 15l6-6 6 6',
    /** Four corners: fit the drawing into the view ("Einpassen"). */
    fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    /** Two boxes, one behind the other: choose several. */
    multi: 'M8 8V4h12v12h-4M4 8h12v12H4z',
    /** The sketch tools (Zeichnen › Skizze): pointer, line with its two ends, rectangle, circle, arc. */
    select: 'M6 3l13 7.5-6 1.5-3 6z',
    line: 'M6.5 17.5 17.5 6.5M3 19a2 2 0 1 0 4 0 2 2 0 1 0-4 0M17 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    rect: 'M4 6h16v12H4z',
    circle: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0',
    arc: 'M4 17a8 8 0 0 1 16 0M4 17h.01M20 17h.01',
    /** "Freihand": the line of a finger. */
    free: 'M4 17c2-7 5-10 7-8s-3 7 0 8 5-9 9-10',
    /** "Kürzen": scissors. */
    trim: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12',
    /** Free contour: an outline with its corners. */
    path: 'M5 18 8 6l6 4 6-5-1 13zM5 18h.01M8 6h.01M14 10h.01M20 5h.01M19 18h.01',
    /** A dimension: two ticks and the arrow between them ("Bemaßen"). */
    dim: 'M4 7v10M20 7v10M5 12h14M8 9l-3 3 3 3M16 9l3 3-3 3',
    enlarge: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
    phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
    photo: 'M4 7h3.5L9 4.5h6L16.5 7H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM8.5 13a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0',
    /** The places files come from: this computer, a cloud, a server, Onshape, a stick. */
    pc: 'M4 5h16v11H4zM9 20h6M12 16v4',
    cloud: 'M7 18a4 4 0 0 1-.6-7.95 6 6 0 0 1 11.5 1A3.5 3.5 0 0 1 17.5 18z',
    server: 'M4 4h16v7H4zM4 13h16v7H4zM7.5 7.5h.01M7.5 16.5h.01M12 7.5h5M12 16.5h5',
    cube: 'M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    stick: 'M8 9h8v12H8zM10 9V3h4v6M12 13v4',
    globe: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9',
  } as const;
  export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
  let { name, size = 24, color = 'currentColor' }: { name: IconName; size?: number; color?: string } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke={color}
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"><path d={PATHS[name]} /></svg>
