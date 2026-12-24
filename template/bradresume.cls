% bradresume.cls: Brad Powell's resume style. Black and white, Space Grotesk + IBM Plex Mono.
% Compile with XeLaTeX or Tectonic. The fonts/ folder must sit next to this file.
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{bradresume}[2026/12/24 Brad Powell resume]
% \documentclass[compact]{bradresume} fits about 15% more on a page.
\newif\ifcompact
\DeclareOption{compact}{\compacttrue}
\ProcessOptions\relax
\LoadClass[10pt]{article}

\RequirePackage[letterpaper,top=0.45in,bottom=0.58in,left=0.6in,right=0.6in,footskip=0.27in]{geometry}
\RequirePackage{fontspec}
\RequirePackage{xcolor}
\RequirePackage{enumitem}
\RequirePackage{needspace}
\RequirePackage{lastpage}
\RequirePackage{fancyhdr}
\RequirePackage[hidelinks,pdfusetitle]{hyperref}

\definecolor{ink}{HTML}{000000}
\definecolor{muted}{HTML}{6B6B6B}
\definecolor{rulegray}{HTML}{D4D4D4}

% Common ligatures are off so "fi" and "fl" copy and parse as plain letters.
\setmainfont{SpaceGrotesk}[Path=fonts/,Extension=.ttf,UprightFont=*-Regular,BoldFont=*-Bold,
  ItalicFont=*-Medium,BoldItalicFont=*-Bold,Ligatures={TeX,NoCommon}]
\newfontfamily\medium{SpaceGrotesk-Medium}[Path=fonts/,Extension=.ttf,Ligatures={TeX,NoCommon}]
\newfontfamily\mono{IBMPlexMono}[Path=fonts/,Extension=.ttf,UprightFont=*-Regular,BoldFont=*-Medium,
  Ligatures={TeX,NoCommon},LetterSpace=3]

% ---- Size knobs: change these to fit more or less on a page -----------------
\newcommand{\bodysize}{\fontsize{8.6}{10.9}\selectfont}
\newcommand{\labelsize}{\fontsize{7.2}{9.6}\selectfont}
\newcommand{\bulletgap}{0.6pt}
\newcommand{\sectiongap}{8pt}
\ifcompact
  \geometry{top=0.4in,bottom=0.52in,left=0.5in,right=0.5in,footskip=0.24in}
  \renewcommand{\bodysize}{\fontsize{8.3}{10.2}\selectfont}
  \renewcommand{\bulletgap}{0.2pt}
  \renewcommand{\sectiongap}{6pt}
\fi
% -----------------------------------------------------------------------------

\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\raggedbottom
\hyphenpenalty=10000
\AtBeginDocument{\bodysize\color{ink}}

% \private{...} prints in your full resume and is removed from the public site and public PDF.
% \public{...}  is the reverse: it appears only on the public site and public PDF.
\newcommand{\private}[1]{#1}
\newcommand{\public}[1]{}

% ---- Header -----------------------------------------------------------------
\newcommand{\@fullname}{}
\newcommand{\@headline}{}
\newcommand{\@reference}{}
\newcommand{\@emailaddr}{}
\newcommand{\name}[1]{\renewcommand{\@fullname}{#1}\title{#1 resume}\author{#1}}
\newcommand{\headline}[1]{\renewcommand{\@headline}{#1}}
\newcommand{\reference}[1]{\renewcommand{\@reference}{#1}}

\newif\if@firstcontact \@firstcontacttrue
\newcommand{\@contactitem}[1]{\if@firstcontact\global\@firstcontactfalse\else\hskip 1.5em plus 0.4em\relax\fi\mbox{#1}}
\newcommand{\@contactlist}{}
\newcommand{\@addcontact}[1]{\g@addto@macro\@contactlist{\@contactitem{#1}}}
\newcommand{\email}[1]{\renewcommand{\@emailaddr}{#1}\@addcontact{\href{mailto:#1}{#1}}}
\newcommand{\phone}[1]{\@addcontact{#1}}
\newcommand{\website}[1]{\@addcontact{\href{https://#1}{#1}}}
\newcommand{\linkedin}[1]{\@addcontact{\href{https://linkedin.com/in/#1}{linkedin.com/in/#1}}}
\newcommand{\github}[1]{\@addcontact{\href{https://github.com/#1}{github.com/#1}}}
\newcommand{\clearance}[1]{\@addcontact{#1}}

\newcommand{\makeheader}{%
  {\fontsize{27}{28}\selectfont\bfseries\addfontfeature{LetterSpace=-3}\@fullname\par}%
  \vspace{3pt}%
  {\fontsize{10.5}{13}\selectfont\@headline\par}%
  \vspace{5pt}{\color{ink}\hrule height 0.8pt}\vspace{5pt}%
  {\raggedright\mono\labelsize\color{muted}\@contactlist\par}%
}

% ---- Body -------------------------------------------------------------------
\renewcommand{\section}[1]{%
  \par\needspace{5\baselineskip}\addvspace{\sectiongap}%
  {\color{ink}\hrule height 0.4pt}\vspace{4pt}%
  {\fontsize{12}{14}\selectfont\bfseries\addfontfeature{LetterSpace=-1}#1\par}%
  \nobreak\vspace{2pt}}

% \org{Name}{Location}: an employer, school or project.
\newcommand{\org}[2]{\par\needspace{5\baselineskip}\addvspace{5pt}{\fontsize{10}{12.5}\selectfont\bfseries #1}\hfill{\mono\labelsize\color{muted}#2}\par\nobreak}
% \role{Title}{Dates}: a job title, degree or subtitle under \org.
\newcommand{\role}[2]{\par\needspace{3\baselineskip}\addvspace{2.5pt}{\medium #1}\hfill{\mono\labelsize\color{muted}#2}\par\nobreak\vspace{1pt}}

% \skills{Category}{one, two, three}: a line in a skills section.
\newcommand{\skills}[2]{\par\addvspace{2.5pt}{\medium #1:} #2\par}

\newlist{bullets}{itemize}{1}
\setlist[bullets]{label={\color{muted}\textendash},leftmargin=1.1em,labelsep=0.5em,itemsep=\bulletgap,parsep=0pt,topsep=0.5pt,partopsep=0pt,before=\raggedright}

% ---- Footer -----------------------------------------------------------------
\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
\fancyfoot[L]{\mono\labelsize\color{muted}\@emailaddr}
\fancyfoot[C]{\mono\labelsize\color{muted}\@reference}
\fancyfoot[R]{\mono\labelsize\color{muted}PAGE \thepage\ / \pageref*{LastPage}}
