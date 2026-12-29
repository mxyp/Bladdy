import type { Session } from '../preferences.ts'

export default defineBackground(() => {
  // A single-use ticket keeps credentials out of URLs and browser storage.
  const pending = new Map<string, Session>()
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'start' && sender.url === chrome.runtime.getURL('popup.html')) {
      const ticket = crypto.randomUUID()
      pending.set(ticket, message.session)
      setTimeout(() => pending.delete(ticket), 15000)
      chrome.windows.create({
        type: 'popup', width: 960, height: 680,
        url: chrome.runtime.getURL(`player.html?source=${message.source}&ticket=${ticket}`)
      }).then(() => respond(true), () => {
        pending.delete(ticket)
        respond(false)
      })
      return true
    }

    if (!sender.url?.startsWith(chrome.runtime.getURL('player.html?'))) return
    const params = new URL(sender.url).searchParams
    if (message === 'session') {
      const ticket = params.get('ticket') ?? ''
      const session = pending.get(ticket)
      pending.delete(ticket)
      respond(session)
      return
    }
    if (message !== 'capture') return
    const targetTabId = Number(params.get('source'))
    chrome.tabCapture.getMediaStreamId({ targetTabId, consumerTabId: sender.tab?.id })
      .then(id => respond({ id }), error => respond({ error: error.message }))
    return true
  })
})
