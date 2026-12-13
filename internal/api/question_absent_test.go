package api

import (
	"context"
	"net/http"
	"testing"

	"github.com/mschulkind-oss/vantage/internal/model"
	"github.com/stretchr/testify/require"
)

// fixedScanner answers every scan with the same questions for a.md.
type fixedScanner struct{ questions []ScannedQuestion }

func (f fixedScanner) Scan(context.Context, string, string) (map[string][]ScannedQuestion, error) {
	return map[string][]ScannedQuestion{"a.md": f.questions}, nil
}

// fixedDocScanner mimics CLIQuestionScanner: repeated ids have empty ID on
// their ScannedQuestion entries and are listed in DirectiveIDs.
type fixedDocScanner struct{ doc ScannedDocument }

func (f fixedDocScanner) Scan(ctx context.Context, root, path string) (map[string][]ScannedQuestion, error) {
	return map[string][]ScannedQuestion{"a.md": f.doc.Questions}, nil
}

func (f fixedDocScanner) ScanDocuments(context.Context, string, string) (map[string]ScannedDocument, error) {
	return map[string]ScannedDocument{"a.md": f.doc}, nil
}

const absentDoc = "# Plan\n\none\ntwo\nthree\nfour\n"

// The planning page learns of a removed id from the reviews request itself: it
// records the mark and answers with it, without waiting for a question comment.
func TestPlanningReviewsRecordsTheAbsentMark(t *testing.T) {
	e := newPlanningEnv(t, map[string]string{"a.md": absentDoc})
	deps := e.h.deps
	deps.QuestionScanner = fixedScanner{questions: []ScannedQuestion{{ID: "OQ-1", UnitLine: 3, UnitEndLine: 4, UnitText: "x"}}}
	e.h = NewHandlers(deps)

	rd := model.NewReviewData("a.md")
	gone := model.NewReviewComment("c1", "about OQ-2", 1717000000)
	gone.QuestionID = "OQ-2"
	here := model.NewReviewComment("c2", "about OQ-1", 1717000000)
	here.QuestionID = "OQ-1"
	rd.Comments = append(rd.Comments, gone, here)
	require.NoError(t, e.h.deps.Reviews.Save("a.md", e.repo, rd))

	w := e.reviews(`{"paths":["a.md"]}`)
	require.Equal(t, http.StatusOK, w.Code, w.Body.String())
	var got struct {
		Reviews []struct {
			Review model.ReviewData `json:"review"`
		} `json:"reviews"`
	}
	decode(t, w, &got)
	require.Len(t, got.Reviews, 1)
	byID := map[string]model.ReviewComment{}
	for _, c := range got.Reviews[0].Review.Comments {
		byID[c.ID] = c
	}
	require.True(t, byID["c1"].QuestionAbsent, "OQ-2 is named nowhere in a readable scan")
	require.False(t, byID["c2"].QuestionAbsent)
}

// The real scanner reports an id the document declares twice with null id on
// its questions and the id in directiveIds; DocumentObserver marks it repeated
// so the store does not call it absent.
func TestDocumentObserverReportsRepeatedIds(t *testing.T) {
	e := newCmdEnv(t)
	writeFile(t, e.dir, "a.md", absentDoc)
	svc := RepoServices{Repo: e.repo, Git: e.git, FS: e.fs}

	// Both via DirectiveIDs (the real scanner's output shape)...
	obs := NewDocumentObserver(e.h.deps.Reviews, fixedDocScanner{doc: ScannedDocument{
		DirectiveIDs: []string{"OQ-1", "OQ-3"},
		Questions: []ScannedQuestion{
			{ID: "", UnitLine: 3, UnitEndLine: 4, UnitText: "x"},
			{ID: "", UnitLine: 5, UnitEndLine: 6, UnitText: "y"},
			{ID: "OQ-3", UnitLine: 5, UnitEndLine: 6, UnitText: "z"},
		},
	}})
	sc := obs.Source(svc, "a.md")().Scanned()
	require.NotNil(t, sc)
	require.True(t, sc.Repeated["OQ-1"])
	require.NotContains(t, sc.Units, "OQ-1")
	require.False(t, sc.Repeated["OQ-3"])
	require.Contains(t, sc.Units, "OQ-3")

	// ...and via duplicate non-empty IDs from simple QuestionScanner mocks.
	obs2 := NewDocumentObserver(e.h.deps.Reviews, fixedScanner{questions: []ScannedQuestion{
		{ID: "OQ-1", UnitLine: 3, UnitEndLine: 4, UnitText: "x"},
		{ID: "OQ-1", UnitLine: 5, UnitEndLine: 6, UnitText: "y"},
		{ID: "OQ-3", UnitLine: 5, UnitEndLine: 6, UnitText: "z"},
	}})
	sc2 := obs2.Source(svc, "a.md")().Scanned()
	require.NotNil(t, sc2)
	require.True(t, sc2.Repeated["OQ-1"])
	require.NotContains(t, sc2.Units, "OQ-1")
	require.False(t, sc2.Repeated["OQ-3"])
	require.Contains(t, sc2.Units, "OQ-3")
}
