import { createApp } from 'vue'
import App from './App.vue'
import DesktopLyric from './DesktopLyric.vue'
import './assets/main.css'

// 同一个入口文件同时服务主窗口与桌面歌词窗口（通过 hash 区分）
const isDesktopLyric = window.location.hash.includes('desktop-lyric')
createApp(isDesktopLyric ? DesktopLyric : App).mount('#app')
