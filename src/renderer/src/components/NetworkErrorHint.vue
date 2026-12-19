<script setup lang="ts">
import { ICONS } from '../icons'
</script>

<template>
  <div class="net-hint" role="note">
    <span class="net-hint-ico" v-html="ICONS.alert"></span>
    <span class="net-hint-txt">
      请检查代理是否中断，或节点是否失效：可尝试<b>更换节点</b>或<b>刷新代理</b>，然后点「重试」。
    </span>
  </div>
</template>

<style scoped>
.net-hint {
  display: inline-flex;
  align-items: flex-start;
  gap: 7px;
  max-width: 470px;
  margin-top: 4px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 190, 100, 0.26);
  background: rgba(255, 190, 100, 0.08);
  color: #f0d6a4;
  font-size: 11.5px;
  line-height: 1.65;
  text-align: left;
}
.net-hint-ico {
  display: inline-flex;
  margin-top: 2px;
  flex: 0 0 auto;
  color: #ffd28a;
}
.net-hint-ico :deep(svg) {
  width: 13px;
  height: 13px;
}
.net-hint-txt b {
  color: #ffe4b5;
  font-weight: 600;
}
</style>
