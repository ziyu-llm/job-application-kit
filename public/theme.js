// 页面画出来之前先定好深浅色，不然会闪一下白。chrome.storage 读得慢，所以看 localStorage 里的那份副本（src/ui/theme.ts 写）
document.documentElement.dataset.m = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
