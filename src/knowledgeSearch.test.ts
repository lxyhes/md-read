import { describe, expect, it } from 'vitest'
import { parseMarkdown } from './parser'
import { knowledgeOverviewMatches, searchKnowledge } from './knowledgeSearch'

describe('knowledge search', () => {
  it('samples body text across the named document for an overview', () => {
    const document = parseMarkdown('AGENTS.md', '# 文件说明\n\n## 适用范围\n\n覆盖开发和测试。\n\n## 规则\n\n优先遵循用户本轮要求。\n\n## Windows\n\n使用 PowerShell 运行本地检查。')
    expect(knowledgeOverviewMatches(document).map(match => match.snippet)).toEqual([
      '覆盖开发和测试。', '优先遵循用户本轮要求。', '使用 PowerShell 运行本地检查。',
    ])
  })
  it('matches single-character numbers and identifiers as complete tokens', () => {
    const document = parseMarkdown('limits.md', '重试次数为 3，对应变量为 x。\n\n超时为 30 秒，对应变量为 xx。')
    for (const query of ['3', 'X']) {
      expect(searchKnowledge([document], query).map(match => match.snippet)).toEqual(['重试次数为 3，对应变量为 x。'])
    }
  })
  it('keeps supporting text beyond the old 150-character preview', () => {
    const document = parseMarkdown('long.md', `# 说明\n\n知识库${'需要检查资料内容。'.repeat(30)}最终结论：必须保留原文。`)
    const match = searchKnowledge([document], '知识库')[0]
    expect(match.snippet).toContain('最终结论')
    expect(match.snippet.length).toBeLessThanOrEqual(1202)
  })

  it('uses the requested budget when only one document matches', () => {
    const document = parseMarkdown('guide.md', '# 部署\n\n部署环境准备。\n\n部署数据库迁移。\n\n部署网络规则配置。\n\n部署服务健康检查。\n\n部署回滚版本。')
    expect(searchKnowledge([document], '部署', 8).length).toBeGreaterThan(3)
    expect(searchKnowledge([document], '部署', 2)).toHaveLength(2)
    expect(searchKnowledge([document], '', 8)).toEqual([])
  })

  it('centres bounded excerpts near a late matching passage', () => {
    const document = parseMarkdown('long.md', `# 说明\n\n${'无关的开场说明。'.repeat(200)}知识库的关键结论。${'补充信息。'.repeat(300)}`)
    const match = searchKnowledge([document], '知识库')[0]
    expect(match.snippet).toContain('知识库的关键结论')
    expect(match.snippet.length).toBeLessThanOrEqual(1202)
  })
  it('finds relevant Markdown regions and returns a readable excerpt', () => {
    const document = parseMarkdown('guide.md', '# 阅读指南\n\n离线知识库可以帮助你快速找到已经保存的资料。')
    const matches = searchKnowledge([document], '知识库')

    expect(matches).toHaveLength(1)
    expect(matches[0].document.title).toBe('阅读指南')
    expect(matches[0].snippet).toContain('知识库')
  })

  it('ranks title and heading matches higher and spreads results across documents', () => {
    const first = parseMarkdown('guide.md', '# 部署指南\n\n部署需要先准备环境。\n\n部署后检查日志。\n\n部署完成后验证服务。\n\n部署问题请查看运行记录。')
    const second = parseMarkdown('operations.md', '# 运维手册\n\n部署失败时先检查数据库连接。')
    const matches = searchKnowledge([first, second], '部署', 8)

    expect(matches[0]?.region.type).toBe('heading')
    expect(matches.filter((match) => match.document.id === first.id).length).toBeLessThanOrEqual(4)
    expect(matches.some((match) => match.document.id === second.id)).toBe(true)
  })

  it('ignores question filler and ranks rarer evidence above repeated generic terms', () => {
    const generic = parseMarkdown('notes.md', '# 项目说明\n\n项目项目项目的一般介绍。')
    const answer = parseMarkdown('release.md', '# 发布手册\n\n上线前必须先执行数据库迁移。')
    const matches = searchKnowledge([generic, answer], '请问这个项目如何执行数据库迁移？')

    expect(matches[0]?.document.id).toBe(answer.id)
  })

  it('retrieves representative sections for corpus summaries without literal matches', () => {
    const first = parseMarkdown('alpha.md', '# Alpha\n\n## 目标\n\n保护用户的本地文件。\n\n## 限制\n\n目前只支持 Markdown。')
    const second = parseMarkdown('beta.md', '# Beta\n\n## 能力\n\n支持跨文档问答。\n\n## 计划\n\n后续增加评测集。')
    const matches = searchKnowledge([first, second], '总结全部资料的核心要点', 8)

    expect(matches.length).toBeGreaterThanOrEqual(4)
    expect(new Set(matches.map((match) => match.document.id))).toEqual(new Set([first.id, second.id]))
  })

  it('adds adjacent text to model context while keeping the citation excerpt precise', () => {
    const document = parseMarkdown('deploy.md', '# 部署\n\n前置条件：先备份数据库。\n\n执行升级脚本 deploy.sh。\n\n完成后检查健康接口。')
    const match = searchKnowledge([document], 'deploy.sh')[0]

    expect(match.snippet).toBe('执行升级脚本 deploy.sh。')
    expect(match.context).toContain('先备份数据库')
    expect(match.context).toContain('检查健康接口')
  })

  it('removes highly similar excerpts from the same document', () => {
    const document = parseMarkdown('repeat.md', '# 说明\n\n知识库支持跨文档检索和原文引用。\n\n知识库支持跨文档检索和原文引用。')
    expect(searchKnowledge([document], '知识库')).toHaveLength(1)
  })

  it('samples the whole document when a title-matched question asks for an overview', () => {
    const sections = Array.from({ length: 14 }, (_, index) => `第 ${index + 1} 章的独立内容 ${String.fromCharCode(65 + index)}。`)
    sections[13] += ' 最终结论在这里。'
    const document = parseMarkdown('deploy.md', `# 部署指南\n\n${sections.join('\n\n')}`)
    const matches = searchKnowledge([document], '总结部署指南的核心要点', 8)
    expect(matches).toHaveLength(8)
    expect(matches.some((match) => match.snippet.includes('最终结论'))).toBe(true)
  })
})
