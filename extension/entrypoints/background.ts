export default defineBackground(() => {
  chrome.action.onClicked.addListener(tab => {
    chrome.windows.create({
      type: 'popup', width: 960, height: 660,
      url: chrome.runtime.getURL('player.html?source=' + tab.id)
    })
  })

  // Request a short-lived stream ID only when the player is ready.
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message !== 'capture' || !sender.url?.startsWith(chrome.runtime.getURL('player.html?'))) return
    const targetTabId = Number(new URL(sender.url).searchParams.get('source'))
    chrome.tabCapture.getMediaStreamId({ targetTabId, consumerTabId: sender.tab?.id })
      .then(id => respond({ id }), error => respond({ error: error.message }))
    return true
  })
})
