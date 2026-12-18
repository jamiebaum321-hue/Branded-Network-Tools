import io
import textwrap
from pathlib import Path


report_headings = {'Introductions', 'Social media activity', 'Press activity', 'Goals and deliverables', 'Completed and outcomes', 'Outstanding work', 'Introductions and next steps',
                   'Connection updates', 'Project milestones', 'Client notes', 'Intake and files', 'Pipeline changes'}


def report_lines(report):
    # The exported document already displays the generated title and date range.
    # Older saved drafts start with the previous title and "YYYY-MM-DD to YYYY-MM-DD" range.
    body = report['body'].replace('\r\n', '\n')
    for prefix in (f"{report['title']}\n\n{report['period']}\n\n",
                   f"{report['client']} · Weekly update\n\n{report['start_day']} to {report['end_day']}\n\n"):
        body = body.removeprefix(prefix)
    return body.splitlines()


def workbook(report):
    import xlsxwriter

    buffer = io.BytesIO()
    with xlsxwriter.Workbook(buffer, {'in_memory': True}) as book:
        book.set_properties({'title': 'Weekly update', 'author': 'Branded Network Tools'})
        sheet = book.add_worksheet('Weekly update')
        sheet.hide_gridlines(2)
        sheet.set_column(0, 0, 94)
        sheet.set_column(1, 1, 24)
        sheet.set_landscape()
        sheet.fit_to_pages(1, 0)
        sheet.set_header('&LBRANDED NETWORK&RCLIENT DELIVERY')
        sheet.set_footer('&RPage &P of &N')
        title = book.add_format({'bold': True, 'font_size': 18, 'font_color': '#FFFFFF', 'bg_color': '#10253D',
                                 'indent': 1, 'valign': 'vcenter', 'text_wrap': True})
        period = book.add_format({'font_color': '#495C70', 'bg_color': '#EDF2F5', 'indent': 1})
        heading = book.add_format({'bold': True, 'font_color': '#204E80', 'bg_color': '#E3EDF6'})
        item = book.add_format({'text_wrap': True, 'valign': 'top'})
        client_title = report['title']
        sheet.write_string(0, 0, client_title, title)
        sheet.write_blank(0, 1, None, title)
        wordmark = Path(__file__).resolve().parents[1] / 'public/assets/brand/wordmark.png'
        sheet.insert_image(0, 1, str(wordmark), {'x_scale': .24, 'y_scale': .24, 'x_offset': 10,
                                                'y_offset': 9, 'description': 'Branded Network'})
        sheet.set_row(0, max(42, 25 * len(textwrap.wrap(client_title, width=53))))
        sheet.write_string(1, 0, report['period'], period)
        sheet.freeze_panes(2, 0)
        row = 3
        for line in report_lines(report):
            if not line.strip():
                sheet.set_row(row, 8)
                row += 1
                continue
            # Keep long narrative entries readable within Excel's row-height limit.
            for chunk in textwrap.wrap(line, width=900, replace_whitespace=False, drop_whitespace=False,
                                       expand_tabs=False, break_on_hyphens=False):
                sheet.write_string(row, 0, chunk, heading if line in report_headings else item)
                sheet.set_row(row, max(21, 16 * len(textwrap.wrap(chunk, width=82)) + 4))
                row += 1
    return buffer.getvalue()
