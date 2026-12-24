from app.rag.chunker import chunk_pages


def test_chunk_order_and_page_boundaries_are_stable():
    result=chunk_pages([(1,"a "*900),(2,"b "*900)],size=100,overlap=10)
    assert result[0][0]==1
    assert result[-1][0]==2
    assert [index for _,index,_ in result]==list(range(len(result)))
    assert all(text.strip() for _,_,text in result)
