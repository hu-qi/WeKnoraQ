<script setup lang="ts">
import { onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useInstanceStore } from './stores/instance';

const router = useRouter();
const route = useRoute();
const instanceStore = useInstanceStore();

onMounted(async () => {
  await instanceStore.bootstrap();
  // 浮窗（/#/quick）是独立小窗，未配置实例时也应留在原地给出提示，
  // 而不是把浮窗替换成整个连接页。
  if (!instanceStore.hasInstance && route.name !== 'quick') {
    await router.replace({ name: 'connect' });
  }
});
</script>

<template>
  <router-view />
</template>
