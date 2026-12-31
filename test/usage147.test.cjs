const test=require('node:test'),assert=require('node:assert/strict')
const {chatGuidance:g}=require('../out/chatGuidance')
test('Find all work tools together when discovery is necessary',()=>{
 assert.match(g,/get_context.*If discovery.*start_task, report_progress and submit_review in one lookup/)
 assert.ok(Buffer.byteLength(g)<2000)
})
