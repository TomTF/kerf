<script lang="ts">
  /** "Dateien öffnen" under every place in Einstellungen: on to its files in Zeichnen. */
  import { m } from '../../i18n/i18n.svelte';
  import { draw } from '../../cam/draw.svelte';
  import { nav } from '../../nav.svelte';
  import { places, type Place } from '../../places/places.svelte';
  import Button from '../Button.svelte';

  let { place, quiet = false }: { place: Place; quiet?: boolean } = $props();
  function go() {
    draw.mode = 'file';
    void places.enter(place);
    nav.sketch = true;
  }
</script>

<div><Button variant={quiet ? 'secondary' : 'primary'} size="l" onclick={go}>{m().places.set.open}</Button></div>
