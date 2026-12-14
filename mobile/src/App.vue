<script setup lang="ts">
import { onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useInstanceStore } from './stores/instance';

const router = useRouter();
const instanceStore = useInstanceStore();

onMounted(async () => {
  await instanceStore.bootstrap();
  if (!instanceStore.hasInstance) {
    await router.replace({ name: 'connect' });
  }
});
</script>

<template>
  <router-view />
</template>
