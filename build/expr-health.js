(async () => { const s = await window.api.invoke('settings:get'); return '界面取设置正常，键数=' + Object.keys(s).length + '，主模型=' + (s.chatModel ? '在' : '空'); })()
