import aiBotLogo from './assets/web-sites/ai-bot.png'
import toolifyLogo from './assets/web-sites/toolify.png'
import jiqizhixinLogo from './assets/web-sites/jiqizhixin.png'
import githubLogo from './assets/web-sites/github.png'
import mdnLogo from './assets/web-sites/mdn.png'
import caniuseLogo from './assets/web-sites/caniuse.png'
import pagespeedLogo from './assets/web-sites/pagespeed.png'
import huggingFaceLogo from './assets/web-sites/hugging-face.png'
import helloGithubLogo from './assets/web-sites/hellogithub.png'
import qbitaiLogo from './assets/web-sites/qbitai.png'
import webDevLogo from './assets/web-sites/web-dev.png'
import iconifyLogo from './assets/web-sites/iconify.png'
import aihotLogo from './assets/web-sites/aihot.png'

export const webResourceGroups = [
  {
    name: 'AI 资源',
    sites: [
      { name: 'AI 工具集', url: 'https://ai-bot.cn/', logo: aiBotLogo },
      { name: 'Toolify 工具导航', url: 'https://www.toolify.ai/zh/category', logo: toolifyLogo },
      { name: '每日 AI 资讯', url: 'https://ai-bot.cn/daily-ai-news/', logo: aiBotLogo },
      { name: 'AIHOT', url: 'https://aihot.news/', logo: aihotLogo },
      { name: '机器之心', url: 'https://www.jiqizhixin.com/', logo: jiqizhixinLogo },
      { name: 'Hugging Face Spaces', url: 'https://huggingface.co/spaces', logo: huggingFaceLogo },
      { name: '量子位', url: 'https://www.qbitai.com/', logo: qbitaiLogo },
    ],
  },
  {
    name: '网站开发',
    sites: [
      { name: 'GitHub 热门项目', url: 'https://github.com/trending', logo: githubLogo },
      { name: 'HelloGitHub', url: 'https://hellogithub.com/', logo: helloGithubLogo },
      { name: 'MDN Web 文档', url: 'https://developer.mozilla.org/zh-CN/', logo: mdnLogo },
      { name: 'Can I use 兼容性', url: 'https://caniuse.com/', logo: caniuseLogo },
      { name: 'PageSpeed Insights', url: 'https://pagespeed.web.dev/', logo: pagespeedLogo },
      { name: 'web.dev', url: 'https://web.dev/', logo: webDevLogo },
      { name: 'Iconify 图标库', url: 'https://icon-sets.iconify.design/', logo: iconifyLogo },
    ],
  },
]
