<script lang="ts">
  let { title, stage, text }: { title: string; stage: number; text: string } = $props();
</script>

<div class="wrap">
  <div class="box">
    <span class="badge">Stufe {stage}</span>
    <h2>{title}</h2>
    <p>{text}</p>
  </div>
</div>

<style>
  .wrap {
    flex: 1;
    display: grid;
    place-items: center;
    padding: var(--space-6);
  }
  .box {
    max-width: 420px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .badge {
    font-size: 12px;
    font-weight: 600;
    color: var(--accent-strong);
    background: var(--accent-bg);
    padding: 4px 10px;
    border-radius: 999px;
  }
  h2 {
    margin: var(--space-2) 0 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
  }
  p {
    margin: 0;
    color: var(--text-muted);
    line-height: 1.5;
  }
</style>
