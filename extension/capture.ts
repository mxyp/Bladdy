export async function capture(): Promise<MediaStream> {
  const { id, error }: { id?: string, error?: string } = await chrome.runtime.sendMessage('capture')
  if (error || !id) throw new Error(error || 'No stream ID. Reopen Bladdy from the source tab.')
  const constraints = {
    mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: id }
  } as MediaTrackConstraints
  return navigator.mediaDevices.getUserMedia({ audio: constraints, video: constraints })
}
