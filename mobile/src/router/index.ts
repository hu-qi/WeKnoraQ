import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router';
import MobileLayout from '../layouts/MobileLayout.vue';

/**
 * 使用 hash 路由：Tauri / 鸿蒙 ArkWeb 以文件协议或自定义 scheme 加载，
 * history 模式在无服务器回退时刷新会 404。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/quick',
    name: 'quick',
    component: () => import('../views/QuickAskView.vue'),
  },
  {
    path: '/connect',
    name: 'connect',
    component: () => import('../views/ConnectView.vue'),
  },
  {
    path: '/',
    component: MobileLayout,
    children: [
      {
        path: '',
        redirect: { name: 'chat' },
      },
      {
        path: 'chat',
        name: 'chat',
        component: () => import('../views/ChatView.vue'),
        meta: { tab: 'chat' },
      },
      {
        path: 'knowledge',
        name: 'knowledge',
        component: () => import('../views/KnowledgeView.vue'),
        meta: { tab: 'knowledge' },
      },
      {
        path: 'agents',
        name: 'agents',
        component: () => import('../views/AgentsView.vue'),
        meta: { tab: 'agents' },
      },
      {
        path: 'profile',
        name: 'profile',
        component: () => import('../views/ProfileView.vue'),
        meta: { tab: 'profile' },
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: { name: 'chat' },
  },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
});
