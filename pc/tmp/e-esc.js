(() => { document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', keyCode:27, bubbles:true})); return 'ok'; })()
