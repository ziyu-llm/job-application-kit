# 生成 list.zh.docx / list.en.docx（虚构的林晓）。排版照产品负责人真简历的 Word 结构（只照了结构；文字 2026-12-03 全部重写过，和真简历逐字对照过）：
#   - bullet 是 Word 的「项目符号列表」（段落上带 w:numPr），圆点不是打出来的字；
#   - 「项目概览」「技术栈」是普通段落，不在列表里；
#   - 中文版：「相关课程」和「荣誉奖项」在同一个段落里，中间没有换行，只是「荣誉奖项」加粗（真简历就是这样）；英文版中间是软回车（w:br）；
#   - 「技术栈」那一段用了自定义段落样式；
#   - 学校和日期之间有的是一长串空格，有的是 Tab；一句话里加粗和不加粗是两段 run；
#   - 小节标题有的是「标题 1」样式，有的只是普通段落；最后的技能放在表格里。
# 用法：python3 tests/fixtures/resumes/make-list-docx.py（需要 python-docx）
import copy
from pathlib import Path
from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

HERE = Path(__file__).parent

def build(lang, rows, out):
    doc = Document()
    bullet_num_pr = doc.styles['List Bullet'].element.pPr.numPr  # 借默认模板里圆点列表的编号定义

    def para(*runs, style=None):
        p = doc.add_paragraph(style=style)
        for run in runs:
            if run == '\n':
                p.add_run().add_break()
            elif isinstance(run, tuple):
                p.add_run(run[0]).bold = True
            else:
                p.add_run(run)
        return p

    for row in rows:
        kind, runs = row[0], row[1:]
        if kind == 'p':
            para(*runs)
        elif kind == 'custom':  # 自定义的段落样式，mammoth 会报「Unrecognised paragraph style」
            if '简历正文' not in [style.name for style in doc.styles]:
                doc.styles.add_style('简历正文', WD_STYLE_TYPE.PARAGRAPH)
            para(*runs, style='简历正文')
        elif kind == 'h':
            para(*runs, style='Heading 1')
        elif kind == 'li':
            p = para(*runs, style='List Paragraph')
            p._p.get_or_add_pPr().append(copy.deepcopy(bullet_num_pr))
        elif kind == 'table':
            table = doc.add_table(rows=len(runs), cols=1)
            for cell, text in zip(table.columns[0].cells, runs):
                cell.paragraphs[0].add_run(text)
    doc.save(HERE / out)

SPACES = ' ' * 40
build('zh', [
    ('p', ('林晓',)),
    ('p', '  电话：138-0000-0000 | 邮箱：linxiao@example.com  | 地址：上海'),
    ('p', ('教育背景',)),
    ('p', ('东湖大学｜软件工程｜硕士',), SPACES, '2024.09-2026.06'),
    ('p', ('相关课程：',), '时间序列分析，优化方法，算法设计，数据库原理，信息检索，深度学习，因果推断，编译原理'),
    ('p', ('江城师范大学｜经济统计学｜本科',), '\t', '2019.09-2023.06'),
    # 真简历里这两句在同一个段落、中间没有任何换行，只是「荣誉奖项」加粗了、纸上恰好折到下一行
    ('p', ('相关课程：',), '会计学原理，货币银行学，高等数学，线性代数，随机过程与排队论，计量经济学，投资学',
     ('荣誉',), ('奖项',), '：江城师范大学三好学生，校级优秀志愿者，全国大学生统计建模大赛省三等奖'),
    ('h', '实习经历'),
    ('p', ('远帆科技｜数据工程实习生',), SPACES, '2025.05-2025.11'),
    ('li', ('气象数据接入与清洗',), '：用Python与SQL编写定时同步任务，每小时汇总三百个站点的读数，统一时区和单位后写入仓库，保证气温、降水等常用字段十分钟内可查；'),
    ('li', ('读数校验与告警处理',), '：为空值、跳变和重复上报设定阈值，异常读数自动进入待核对队列并通知值班同事，', '减少坏数据对日报和预测模型的干扰，让每天的汛情日报按时发出；'),
    # 列表项中间的加粗小标签不另起一行
    ('li', ('报表整理',), '：把常用查询整理成可复用的数据表与看板。', ('效果：',), '供防汛小组每天早上查看汛情。'),
    ('p', ('项目经历',)),
    ('p', ('门店客流预测系统（GitHub: https://github.com/example/store-forecast）',), '  '),
    ('p', ('项目概览：',), '基于', ('Python',), '构建门店客流预测流程，将天气、节假日和历史客流整理成统一特征表，按周输出各门店未来七天的客流预测与排班建议 '),
    ('custom', ('技术栈：',), 'Python、pandas、LightGBM、SQLite、pytest、特征工程、滚动回测、JSON Schema 校验'),
    ('li', ('生成可直接对接的结果文件：',), '按约定格式输出JSON结果文件，并另存一份可直接导入排班系统的表格，方便门店店长每周下载核对；'),
    ('li', ('用测试守住每次改动的结果：',), '写了一键运行的示例脚本，用pytest给节假日、闭店和极端天气补上测试，避免改模型时把旧结果改坏。'),
    ('h', '专业技能'),
    ('table', '编程语言：Python、SQL、R', '数据工具：pandas、Spark、Airflow、Tableau'),
    ('p', ('语言能力：',), '英语（CET-6）'),
], 'list.zh.docx')

build('en', [
    ('p', ('Xiao Lin',)),
    ('p', 'Phone: +86 138-0000-0000 | Email: linxiao@example.com  | Shanghai, China'),
    ('p', ('EDUCATION',)),
    ('p', ('Donghu University',), '\t', 'Shanghai, China'),
    ('p', 'M.Sc. in Software Engineering, GPA: 3.7', SPACES, '09/2024-06/2026'),
    ('p', ('Courses: ',), 'Time Series Analysis, Optimization Methods, Causal Inference', '\n',
     ('Honors: ',), 'Merit Student, Provincial Third Prize in Statistical Modeling'),
    ('h', 'PROFESSIONAL EXPERIENCE'),
    ('p', ('Yuanfan Tech | ',), 'Data Engineering Intern', '\t', 'Shanghai, China | 05/2025-11/2025'),
    ('li', 'Wrote scheduled sync jobs in Python and SQL that collect readings from 300 weather stations every hour, ', 'with time zone and unit checks that keep common fields queryable within ten minutes.'),
    ('li', 'Set thresholds for empty, jumping and repeated readings, routed suspicious readings to an on-call review and backfill process.'),
    ('p', ('PROJECT EXPERIENCE',)),
    ('p', ('Store Traffic Forecasting',), '\t', '10/2024-01/2025'),
    ('p', ('Overview: ',), 'A weekly forecasting workflow in Python that combines weather, holidays and historical traffic into one feature table.'),
    ('p', ('Tech stack: ',), 'Python, pandas, LightGBM, SQLite, pytest'),
    ('li', 'Exported JSON result files that the scheduling system can import directly.'),
    ('li', 'Added pytest cases for holidays, store closures and extreme weather.'),
    ('h', 'SKILLS'),
    ('table', 'Languages: Python, SQL, R', 'Tools: pandas, Spark, Airflow, Tableau'),
], 'list.en.docx')
