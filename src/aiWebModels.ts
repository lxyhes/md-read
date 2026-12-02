import deepseekLogo from './assets/ai-web/deepseek.svg'
import qwenLogo from './assets/ai-web/qwen.png'
import kimiLogo from './assets/ai-web/kimi.png'
import doubaoLogo from './assets/ai-web/doubao.png'
import yuanbaoLogo from './assets/ai-web/yuanbao.png'
import zhipuLogo from './assets/ai-web/zhipu.png'
import zhidaLogo from './assets/ai-web/zhida.png'
import mimoLogo from './assets/ai-web/mimo.png'
import longcatLogo from './assets/ai-web/longcat.svg'

export const domesticAiWebModels = [
  { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', logo: deepseekLogo },
  { id: 'qwen', name: '通义千问', url: 'https://chat.qwen.ai/', logo: qwenLogo },
  { id: 'kimi', name: 'Kimi', url: 'https://www.kimi.com/', logo: kimiLogo },
  { id: 'doubao', name: '豆包', url: 'https://www.doubao.com/chat/', logo: doubaoLogo },
  { id: 'yuanbao', name: '腾讯元宝', url: 'https://yuanbao.tencent.com/c', logo: yuanbaoLogo },
  { id: 'zhipu', name: '智谱清言', url: 'https://chatglm.cn/', logo: zhipuLogo },
  { id: 'zhida', name: '知乎直答', url: 'https://zhida.zhihu.com/', logo: zhidaLogo },
  { id: 'mimo', name: '小米 MiMo', url: 'https://aistudio.xiaomimimo.com/#/?forcePage=chat', logo: mimoLogo },
  { id: 'longcat', name: '美团 LongCat', url: 'https://longcat.chat/', logo: longcatLogo },
] as const

export type AiWebModel = (typeof domesticAiWebModels)[number]
