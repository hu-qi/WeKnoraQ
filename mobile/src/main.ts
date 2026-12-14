import { createApp } from 'vue';
import { createPinia } from 'pinia';
import TDesign from 'tdesign-mobile-vue';
import 'tdesign-mobile-vue/es/style/index.css';
import App from './App.vue';
import { router } from './router/index';
import './styles/global.css';

createApp(App).use(createPinia()).use(TDesign).use(router).mount('#app');
